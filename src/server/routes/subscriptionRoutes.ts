import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction, type DbExecutor } from '../../db/database.ts';
import { hashActivationCode, normalizeActivationCode } from '../../utils/streamxLogic.ts';
import { requireAuth } from '../middleware/authRbac.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { getPaymentProvider } from '../services/paymentProvider.ts';
import { getActiveSubscriptionSummary } from './authRoutes.ts';

const redeemSchema = z.object({
  code: z.string().trim().min(6).max(64),
});

const checkoutSchema = z.object({
  planId: z.string().trim().min(2).max(120),
  currency: z.enum(['USD', 'TRY', 'EUR']).default('USD'),
});

const verifySessionSchema = z.object({
  sessionId: z.string().trim().min(4).max(256),
});

export async function activateOrExtendSubscriptionTx(
  tx: DbExecutor,
  params: {
    userId: string;
    planId: string;
    durationDays: number;
    paymentProvider: 'stripe' | 'activation_code' | 'admin_grant' | 'manual_provider';
    providerRef: string;
  },
): Promise<{ subscriptionId: string; startsAt: string; expiresAt: string; maxDevices: number }> {
  if (!Number.isSafeInteger(params.durationDays) || params.durationDays < 1 || params.durationDays > 3660) {
    throw new Error('SUBSCRIPTION_DURATION_INVALID');
  }

  // Serialize every entitlement grant for this account. Locking the user row
  // prevents two independent checkouts or voucher redemptions from reading the
  // same expiry and accidentally granting overlapping time instead of stacking.
  const userLock = await tx.query<{ id: string }>(
    'SELECT id FROM users WHERE id = $1 FOR UPDATE',
    [params.userId],
  );
  if (!userLock.rows[0]) throw new Error('SUBSCRIPTION_USER_NOT_FOUND');

  const planRes = await tx.query<{ max_devices: number }>(
    'SELECT max_devices FROM subscription_plans WHERE id = $1 LIMIT 1',
    [params.planId],
  );
  const plan = planRes.rows[0];
  if (!plan) throw new Error('SUBSCRIPTION_PLAN_NOT_FOUND');
  const maxDevices = plan.max_devices;

  const existingActive = await tx.query<{ id: string; expires_at: string }>(
    `SELECT id, expires_at
     FROM subscriptions
     WHERE user_id = $1 AND status = 'active' AND expires_at > NOW()
     ORDER BY expires_at DESC
     LIMIT 1`,
    [params.userId],
  );

  const nowMs = Date.now();
  const baseStartMs = existingActive.rows[0]
    ? Math.max(nowMs, Date.parse(existingActive.rows[0].expires_at))
    : nowMs;
  // A stacked subscription must begin when the previous entitlement expires,
  // not immediately; otherwise multiple active rows overlap and the customer
  // receives less usable time than the sum of the purchased durations.
  const startsAtIso = new Date(baseStartMs).toISOString();
  const expiresAtIso = new Date(baseStartMs + params.durationDays * 24 * 60 * 60 * 1000).toISOString();
  const subscriptionId = `sub_${crypto.randomUUID()}`;

  await tx.query(
    `UPDATE subscriptions
     SET status = 'expired', updated_at = NOW()
     WHERE user_id = $1 AND status = 'active' AND expires_at <= NOW()`,
    [params.userId],
  );

  await tx.query(
    `INSERT INTO subscriptions (id, user_id, plan_id, status, payment_provider, provider_ref, starts_at, expires_at)
     VALUES ($1, $2, $3, 'active', $4, $5, $6, $7)`,
    [
      subscriptionId,
      params.userId,
      params.planId,
      params.paymentProvider,
      params.providerRef,
      startsAtIso,
      expiresAtIso,
    ],
  );

  await tx.query(
    `INSERT INTO notifications (id, user_id, title_ar, title_en, title_tr, body_ar, body_en, body_tr, kind)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'billing')`,
    [
      `notif_${crypto.randomUUID()}`,
      params.userId,
      'تم تفعيل اشتراك StreamX',
      'StreamX Subscription Active',
      'StreamX Aboneliği Etkin',
      'تم تأكيد اشتراكك وتحديث صلاحيات المشاهدة لجميع أجهزتك.',
      'Your subscription has been verified and playback permissions are now active.',
      'Aboneliğiniz doğrulandı ve tüm cihazlarınızda izleme yetkileri etkinleştirildi.',
    ],
  );

  return { subscriptionId, startsAt: startsAtIso, expiresAt: expiresAtIso, maxDevices };
}

export function createSubscriptionAndPaymentRouters() {
  const subRouter = Router();
  const paymentRouter = Router();

  const billingRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    code: 'BILLING_RATE_LIMIT_EXCEEDED',
  });

  // --- SUBSCRIPTIONS ---
  subRouter.get('/current', requireAuth, async (req, res) => {
    try {
      const [summary, history] = await Promise.all([
        getActiveSubscriptionSummary(req.principal!.userId),
        dbQuery<{
          id: string;
          plan_id: string;
          status: string;
          payment_provider: string;
          provider_ref: string;
          starts_at: string;
          expires_at: string;
          created_at: string;
        }>(
          `SELECT id, plan_id, status, payment_provider, provider_ref, starts_at, expires_at, created_at
           FROM subscriptions
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 25`,
          [req.principal!.userId],
        ),
      ]);

      res.json({
        current: summary,
        history: history.rows.map((s) => ({
          id: s.id,
          planId: s.plan_id,
          status: s.status,
          paymentProvider: s.payment_provider,
          providerRef: s.provider_ref,
          startsAt: Date.parse(s.starts_at),
          expiresAt: Date.parse(s.expires_at),
          createdAt: Date.parse(s.created_at),
        })),
      });
    } catch (err) {
      console.error('Subscription current error:', err);
      res.status(500).json({ error: 'SUBSCRIPTION_LOAD_FAILED' });
    }
  });

  subRouter.post('/redeem-code', requireAuth, billingRateLimit, async (req, res) => {
    const parsed = redeemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CODE_FORMAT' });
      return;
    }

    const normalized = normalizeActivationCode(parsed.data.code);
    if (normalized.length < 6) {
      res.status(400).json({ error: 'INVALID_CODE_FORMAT' });
      return;
    }
    const codeHash = await hashActivationCode(normalized);

    try {
      const result = await withDbTransaction(async (tx) => {
        const codeRes = await tx.query<{
          id: string;
          plan_id: string;
          duration_days: number;
          status: string;
          expires_at: string | null;
        }>(
          `SELECT id, plan_id, duration_days, status, expires_at
           FROM activation_codes
           WHERE code_hash = $1
           LIMIT 1`,
          [codeHash],
        );
        const voucher = codeRes.rows[0];
        if (!voucher) {
          throw new Error('CODE_NOT_FOUND');
        }
        if (voucher.status !== 'active') {
          throw new Error('CODE_ALREADY_USED');
        }
        if (voucher.expires_at && Date.parse(voucher.expires_at) <= Date.now()) {
          throw new Error('CODE_EXPIRED');
        }

        const updateRes = await tx.query(
          `UPDATE activation_codes
           SET status = 'redeemed', redeemed_by_user_id = $1, redeemed_at = NOW()
           WHERE id = $2 AND status = 'active'`,
          [req.principal!.userId, voucher.id],
        );
        if (updateRes.rowCount === 0) {
          throw new Error('CODE_ALREADY_USED');
        }

        const activated = await activateOrExtendSubscriptionTx(tx, {
          userId: req.principal!.userId,
          planId: voucher.plan_id,
          durationDays: voucher.duration_days,
          paymentProvider: 'activation_code',
          providerRef: codeHash,
        });

        return {
          planId: voucher.plan_id,
          subscriptionId: activated.subscriptionId,
          expiresAtMs: Date.parse(activated.expiresAt),
          maxDevices: activated.maxDevices,
        };
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      if (
        err instanceof Error &&
        ['CODE_NOT_FOUND', 'CODE_ALREADY_USED', 'CODE_EXPIRED'].includes(err.message)
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('Redeem activation code error:', err);
      res.status(500).json({ error: 'CODE_REDEMPTION_FAILED' });
    }
  });

  subRouter.post('/cancel', requireAuth, async (req, res) => {
    try {
      const updated = await dbQuery(
        `UPDATE subscriptions
         SET status = 'cancelled', auto_renew = FALSE, cancelled_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND status = 'active'`,
        [req.principal!.userId],
      );
      if (updated.rowCount === 0) {
        res.status(404).json({ error: 'NO_ACTIVE_SUBSCRIPTION' });
        return;
      }
      res.json({ ok: true, status: 'cancelled' });
    } catch (err) {
      console.error('Subscription cancel error:', err);
      res.status(500).json({ error: 'SUBSCRIPTION_CANCEL_FAILED' });
    }
  });

  // --- PAYMENTS ---
  paymentRouter.post('/create-checkout', requireAuth, billingRateLimit, async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CHECKOUT_REQUEST' });
      return;
    }

    const provider = getPaymentProvider();
    if (!provider.isConfigured()) {
      res.status(503).json({
        error: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
        message: 'Stripe secret key (STRIPE_SECRET_KEY) is not configured on the server.',
      });
      return;
    }

    const idempotencyHeader = String(req.headers['idempotency-key'] || '').trim();
    const clientIdempotencyKey =
      idempotencyHeader && /^[a-zA-Z0-9_-]{8,128}$/.test(idempotencyHeader)
        ? idempotencyHeader
        : `request_${crypto.randomUUID()}`;
    // Scope the provider/database idempotency key to this account so one user
    // cannot collide with or retrieve another user's checkout session.
    const idempotencyKey = `sx_${crypto
      .createHash('sha256')
      .update(`${req.principal!.userId}:${clientIdempotencyKey}`)
      .digest('hex')}`;

    try {
      const existingPay = await dbQuery<{
        id: string;
        user_id: string;
        plan_id: string;
        currency: 'USD' | 'TRY' | 'EUR';
        status: string;
        provider_payment_id: string | null;
        metadata_json: { checkoutUrl?: string };
      }>(
        'SELECT id, user_id, plan_id, currency, status, provider_payment_id, metadata_json FROM payments WHERE idempotency_key = $1 LIMIT 1',
        [idempotencyKey],
      );
      const previous = existingPay.rows[0];
      if (previous) {
        if (
          previous.user_id !== req.principal!.userId ||
          previous.plan_id !== parsed.data.planId ||
          previous.currency !== parsed.data.currency
        ) {
          res.status(409).json({ error: 'IDEMPOTENCY_KEY_ALREADY_USED' });
          return;
        }
        if (previous.metadata_json?.checkoutUrl) {
          res.json({
            paymentId: previous.id,
            sessionId: previous.provider_payment_id,
            checkoutUrl: previous.metadata_json.checkoutUrl,
            idempotentReplay: true,
          });
          return;
        }
        res.status(409).json({ error: 'CHECKOUT_REQUEST_ALREADY_PROCESSING' });
        return;
      }

      const planRes = await dbQuery<{
        id: string;
        name_en: string;
        description_en: string;
        price_usd: string;
        price_try: string;
        price_eur: string;
        is_active: boolean;
      }>(
        'SELECT id, name_en, description_en, price_usd, price_try, price_eur, is_active FROM subscription_plans WHERE id = $1 LIMIT 1',
        [parsed.data.planId],
      );
      const plan = planRes.rows[0];
      if (!plan || !plan.is_active) {
        res.status(400).json({ error: 'INVALID_PLAN' });
        return;
      }

      const unitAmount =
        parsed.data.currency === 'TRY'
          ? Number(plan.price_try)
          : parsed.data.currency === 'EUR'
            ? Number(plan.price_eur)
            : Number(plan.price_usd);
      const amountCents = Math.round(unitAmount * 100);
      const appUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;

      const session = await provider.createCheckoutSession({
        userId: req.principal!.userId,
        userEmail: req.principal!.email,
        planId: plan.id,
        planName: plan.name_en,
        planDescription: plan.description_en,
        amountCents,
        currency: parsed.data.currency,
        successUrl: `${appUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${appUrl}/?checkout=cancelled`,
        idempotencyKey,
      });

      const paymentId = `pay_${crypto.randomUUID()}`;
      await dbQuery(
        `INSERT INTO payments (id, user_id, plan_id, provider, provider_payment_id, idempotency_key, status, amount_cents, currency, metadata_json)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9::jsonb)`,
        [
          paymentId,
          req.principal!.userId,
          plan.id,
          provider.name,
          session.providerSessionId,
          idempotencyKey,
          amountCents,
          parsed.data.currency,
          JSON.stringify({ checkoutUrl: session.checkoutUrl }),
        ],
      );

      res.json({
        paymentId,
        sessionId: session.providerSessionId,
        checkoutUrl: session.checkoutUrl,
      });
    } catch (err) {
      console.error('Checkout creation error:', err);
      res.status(502).json({ error: 'PAYMENT_CHECKOUT_FAILED' });
    }
  });

  paymentRouter.post('/verify-session', requireAuth, async (req, res) => {
    const parsed = verifySessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_SESSION_ID' });
      return;
    }

    const provider = getPaymentProvider();
    if (!provider.isConfigured()) {
      res.status(503).json({ error: 'PAYMENT_PROVIDER_NOT_CONFIGURED' });
      return;
    }

    try {
      const verified = await provider.verifySession(parsed.data.sessionId, req.principal!.userId);
      if (!verified) {
        res.status(402).json({ error: 'PAYMENT_NOT_VERIFIED' });
        return;
      }

      const activation = await withDbTransaction(async (tx) => {
        if (
          !verified.verified ||
          verified.userId !== req.principal!.userId ||
          verified.providerSessionId !== parsed.data.sessionId ||
          !verified.planId ||
          !Number.isSafeInteger(verified.amountCents) ||
          verified.amountCents <= 0 ||
          !['USD', 'TRY', 'EUR'].includes(verified.currency)
        ) {
          throw new Error('PAYMENT_PROVIDER_DATA_INVALID');
        }

        const payRes = await tx.query<{
          id: string;
          user_id: string;
          plan_id: string;
          provider: string;
          status: string;
          subscription_id: string | null;
          amount_cents: number;
          currency: 'USD' | 'TRY' | 'EUR';
        }>(
          `SELECT id, user_id, plan_id, provider, status, subscription_id, amount_cents, currency
           FROM payments
           WHERE provider_payment_id = $1 OR provider_payment_id = $2
           FOR UPDATE`,
          [verified.providerSessionId, verified.providerPaymentId],
        );
        const payment = payRes.rows[0];
        if (
          !payment ||
          payment.user_id !== req.principal!.userId ||
          payment.user_id !== verified.userId ||
          payment.plan_id !== verified.planId ||
          payment.provider !== provider.name ||
          payment.amount_cents !== verified.amountCents ||
          payment.currency !== verified.currency
        ) {
          throw new Error('PAYMENT_RECORD_MISMATCH');
        }

        if (payment.status === 'succeeded' && payment.subscription_id) {
          return { alreadyProcessed: true, subscriptionId: payment.subscription_id };
        }
        if (payment.status !== 'pending') {
          throw new Error('PAYMENT_NOT_PENDING');
        }

        const planRes = await tx.query<{ duration_days: number }>(
          'SELECT duration_days FROM subscription_plans WHERE id = $1 LIMIT 1',
          [payment.plan_id],
        );
        const durationDays = planRes.rows[0]?.duration_days;
        if (!durationDays || durationDays < 1) {
          throw new Error('PAYMENT_PLAN_INVALID');
        }

        const sub = await activateOrExtendSubscriptionTx(tx, {
          userId: payment.user_id,
          planId: payment.plan_id,
          durationDays,
          paymentProvider: 'stripe',
          providerRef: verified.providerPaymentId,
        });

        await tx.query(
          `UPDATE payments
           SET status = 'succeeded', subscription_id = $1, provider_payment_id = $2, verified_at = NOW(), updated_at = NOW()
           WHERE id = $3 AND status = 'pending'`,
          [sub.subscriptionId, verified.providerPaymentId, payment.id],
        );

        return { alreadyProcessed: false, subscriptionId: sub.subscriptionId, expiresAt: sub.expiresAt };
      });

      res.json({
        verified: true,
        planId: verified.planId,
        amountTotal: verified.amountCents / 100,
        currency: verified.currency,
        paymentIntentId: verified.providerPaymentId,
        ...activation,
      });
    } catch (err) {
      console.error('Payment verify error:', err);
      res.status(502).json({ error: 'PAYMENT_VERIFICATION_FAILED' });
    }
  });

  // Stripe Webhook with HMAC signature verification + strict event_id idempotency
  paymentRouter.post('/webhook/stripe', async (req: Request & { rawBody?: Buffer }, res) => {
    const signature = String(req.headers['stripe-signature'] || '').trim();
    if (!signature) {
      res.status(400).json({ error: 'MISSING_WEBHOOK_SIGNATURE' });
      return;
    }

    const rawBody =
      req.rawBody ??
      (Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {})));

    const provider = getPaymentProvider();
    let verified;
    try {
      verified = provider.parseAndVerifyWebhook(rawBody, signature);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'INVALID_WEBHOOK_SIGNATURE';
      if (msg === 'WEBHOOK_SECRET_NOT_CONFIGURED') {
        res.status(503).json({ error: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
        return;
      }
      res.status(400).json({ error: 'INVALID_WEBHOOK_SIGNATURE' });
      return;
    }

    if (!verified || !verified.providerEventId) {
      res.json({ received: true, ignored: true });
      return;
    }

    try {
      const outcome = await withDbTransaction(async (tx) => {
        if (
          !verified.verified ||
          !verified.providerEventId ||
          !verified.providerSessionId ||
          !verified.providerPaymentId ||
          !verified.userId ||
          !verified.planId ||
          !Number.isSafeInteger(verified.amountCents) ||
          verified.amountCents <= 0 ||
          !['USD', 'TRY', 'EUR'].includes(verified.currency)
        ) {
          throw new Error('PAYMENT_PROVIDER_DATA_INVALID');
        }

        const existingPay = await tx.query<{
          id: string;
          user_id: string;
          plan_id: string;
          provider: string;
          status: string;
          subscription_id: string | null;
          amount_cents: number;
          currency: 'USD' | 'TRY' | 'EUR';
        }>(
          `SELECT id, user_id, plan_id, provider, status, subscription_id, amount_cents, currency
           FROM payments
           WHERE provider_payment_id = $1 OR provider_payment_id = $2
           FOR UPDATE`,
          [verified.providerSessionId, verified.providerPaymentId],
        );
        const payment = existingPay.rows[0];
        if (
          !payment ||
          payment.user_id !== verified.userId ||
          payment.plan_id !== verified.planId ||
          payment.provider !== provider.name ||
          payment.amount_cents !== verified.amountCents ||
          payment.currency !== verified.currency
        ) {
          throw new Error('PAYMENT_RECORD_MISMATCH');
        }

        const dup = await tx.query<{ id: string }>(
          'SELECT id FROM webhook_events WHERE event_id = $1 LIMIT 1',
          [verified.providerEventId],
        );
        if (dup.rows.length > 0 || payment.status === 'succeeded') {
          return { duplicate: true };
        }
        if (payment.status !== 'pending') {
          throw new Error('PAYMENT_NOT_PENDING');
        }

        const planRes = await tx.query<{ duration_days: number }>(
          'SELECT duration_days FROM subscription_plans WHERE id = $1 LIMIT 1',
          [payment.plan_id],
        );
        const durationDays = planRes.rows[0]?.duration_days;
        if (!durationDays || durationDays < 1) {
          throw new Error('PAYMENT_PLAN_INVALID');
        }

        const sub = await activateOrExtendSubscriptionTx(tx, {
          userId: payment.user_id,
          planId: payment.plan_id,
          durationDays,
          paymentProvider: 'stripe',
          providerRef: verified.providerPaymentId,
        });

        await tx.query(
          `UPDATE payments
           SET status = 'succeeded', subscription_id = $1, provider_payment_id = $2, verified_at = NOW(), updated_at = NOW()
           WHERE id = $3 AND status = 'pending'`,
          [sub.subscriptionId, verified.providerPaymentId, payment.id],
        );

        await tx.query(
          `INSERT INTO webhook_events (id, provider, event_id, event_type, signature_verified, payload_summary)
           VALUES ($1, $2, $3, 'checkout.session.completed', TRUE, $4::jsonb)`,
          [
            `whe_${crypto.randomUUID()}`,
            provider.name,
            verified.providerEventId,
            JSON.stringify({
              userId: verified.userId,
              planId: verified.planId,
              amountCents: verified.amountCents,
              currency: verified.currency,
            }),
          ],
        );

        return { duplicate: false, subscriptionId: sub.subscriptionId };
      });

      res.json({ received: true, ...outcome });
    } catch (err) {
      console.error('Webhook processing error:', err);
      res.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
    }
  });

  return { subRouter, paymentRouter };
}
