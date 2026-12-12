import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

const activeStores: Map<string, RateBucket>[] = [];

const DEFAULT_MAX_RATE_LIMIT_KEYS = 50_000;
const OVERFLOW_RATE_LIMIT_KEY = '__streamx_rate_limit_overflow__';

export function resetAllRateLimiters(): void {
  for (const store of activeStores) {
    store.clear();
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  code?: string;
  keyFn?: (req: Request) => string;
  maxKeys?: number;
}) {
  const store = new Map<string, RateBucket>();
  let sweepCounter = 0;
  activeStores.push(store);

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.STREAMX_DISABLE_RATE_LIMIT === '1') {
      next();
      return;
    }

    const now = Date.now();
    const maxKeys =
      Number.isSafeInteger(options.maxKeys) && (options.maxKeys ?? 0) > 0
        ? options.maxKeys!
        : DEFAULT_MAX_RATE_LIMIT_KEYS;

    // Expired client buckets must not accumulate forever. Sweep periodically,
    // and whenever the bounded store reaches capacity.
    if (store.size >= maxKeys || ++sweepCounter % 256 === 0) {
      for (const [bucketKey, bucket] of store) {
        if (bucket.resetAt <= now) store.delete(bucketKey);
      }
    }

    const requestedKey = options.keyFn ? options.keyFn(req) : req.ip || 'unknown';
    // Once the store is full, group new identities into one bounded overflow
    // bucket rather than evicting active clients or growing memory without limit.
    const key =
      store.has(requestedKey) || store.size < maxKeys
        ? requestedKey
        : OVERFLOW_RATE_LIMIT_KEY;
    let existing = store.get(key);
    if (existing && existing.resetAt <= now) {
      store.delete(key);
      existing = undefined;
    }

    if (!existing) {
      store.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - 1)));
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({
        error: options.code || 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - existing.count)));
    next();
  };
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  // In production, trust only explicitly configured origins. Forwarded host
  // headers are supplied by proxy infrastructure and must not expand the CORS
  // allowlist dynamically.
  if (process.env.NODE_ENV !== 'production') {
    const host = req.get('host');
    if (host) {
      allowed.add(`https://${host}`);
      allowed.add(`http://${host}`);
    }
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid URL
    }
  }
  const extra = process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) || [];
  for (const origin of extra) {
    allowed.add(origin);
  }
  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

export function strictCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const allowed = getAllowedOrigins(req);
  if (!allowed.has(origin)) {
    if (req.method === 'OPTIONS') {
      res.status(403).json({ error: 'CORS_ORIGIN_FORBIDDEN' });
      return;
    }
    res.status(403).json({ error: 'CORS_ORIGIN_FORBIDDEN' });
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-Device-Id');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}
