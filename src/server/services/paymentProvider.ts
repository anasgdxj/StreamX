import Stripe from 'stripe';

export interface CheckoutSessionRequest {
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  planDescription: string;
  amountCents: number;
  currency: 'USD' | 'TRY' | 'EUR';
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
}

export interface CheckoutSessionResult {
  providerSessionId: string;
  checkoutUrl: string;
}

export interface VerifiedPaymentResult {
  verified: boolean;
  providerEventId?: string;
  providerSessionId: string;
  providerPaymentId: string;
  userId: string;
  planId: string;
  amountCents: number;
  currency: 'USD' | 'TRY' | 'EUR';
}

export interface PaymentProviderAdapter {
  readonly name: string;
  isConfigured(): boolean;
  createCheckoutSession(req: CheckoutSessionRequest): Promise<CheckoutSessionResult>;
  verifySession(sessionId: string, expectedUserId: string): Promise<VerifiedPaymentResult | null>;
  parseAndVerifyWebhook(rawBody: Buffer, signatureHeader: string): VerifiedPaymentResult | null;
}

export class StripePaymentProvider implements PaymentProviderAdapter {
  readonly name = 'stripe';

  private getClient(): Stripe | null {
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    if (!key) return null;
    return new Stripe(key);
  }

  isConfigured(): boolean {
    return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  }

  async createCheckoutSession(req: CheckoutSessionRequest): Promise<CheckoutSessionResult> {
    const stripe = this.getClient();
    if (!stripe) {
      throw new Error('PAYMENT_PROVIDER_NOT_CONFIGURED');
    }

    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        customer_email: req.userEmail,
        metadata: {
          userId: req.userId,
          planId: req.planId,
          idempotencyKey: req.idempotencyKey,
        },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: req.currency.toLowerCase(),
              unit_amount: req.amountCents,
              product_data: {
                name: `StreamX — ${req.planName}`,
                description: req.planDescription,
              },
            },
          },
        ],
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
      },
      { idempotencyKey: req.idempotencyKey },
    );

    if (!session.url) {
      throw new Error('STRIPE_CHECKOUT_URL_MISSING');
    }

    return {
      providerSessionId: session.id,
      checkoutUrl: session.url,
    };
  }

  async verifySession(sessionId: string, expectedUserId: string): Promise<VerifiedPaymentResult | null> {
    const stripe = this.getClient();
    if (!stripe) {
      throw new Error('PAYMENT_PROVIDER_NOT_CONFIGURED');
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const metaUserId = session.metadata?.userId || session.metadata?.uid;
    if (session.payment_status !== 'paid' || metaUserId !== expectedUserId) {
      return null;
    }

    return {
      verified: true,
      providerSessionId: session.id,
      providerPaymentId:
        typeof session.payment_intent === 'string' ? session.payment_intent : session.id,
      userId: metaUserId,
      planId: session.metadata?.planId || '',
      amountCents: session.amount_total ?? 0,
      currency: ((session.currency || 'usd').toUpperCase() as 'USD' | 'TRY' | 'EUR'),
    };
  }

  parseAndVerifyWebhook(rawBody: Buffer, signatureHeader: string): VerifiedPaymentResult | null {
    const stripe = this.getClient();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!stripe || !webhookSecret) {
      throw new Error('WEBHOOK_SECRET_NOT_CONFIGURED');
    }

    const event = stripe.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
    if (event.type !== 'checkout.session.completed') {
      return null;
    }

    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.userId || session.metadata?.uid || '';
    const planId = session.metadata?.planId || '';
    if (session.payment_status !== 'paid' || !userId || !planId) {
      return null;
    }

    return {
      verified: true,
      providerEventId: event.id,
      providerSessionId: session.id,
      providerPaymentId:
        typeof session.payment_intent === 'string' ? session.payment_intent : session.id,
      userId,
      planId,
      amountCents: session.amount_total ?? 0,
      currency: ((session.currency || 'usd').toUpperCase() as 'USD' | 'TRY' | 'EUR'),
    };
  }
}

let activeProvider: PaymentProviderAdapter = new StripePaymentProvider();

export function getPaymentProvider(): PaymentProviderAdapter {
  return activeProvider;
}

export function setPaymentProviderForTests(provider: PaymentProviderAdapter): void {
  activeProvider = provider;
}
