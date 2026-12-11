import dotenv from 'dotenv';
import express, { type Express, type Request } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRateLimiter,
  securityHeadersMiddleware,
  strictCorsMiddleware,
} from './src/server/middleware/security.ts';
import { createApiV1Router } from './src/server/routes/apiV1.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeadersMiddleware);
  app.use(strictCorsMiddleware);

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  const apiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 240,
    code: 'API_RATE_LIMIT_EXCEEDED',
  });
  app.use('/api/v1', apiLimiter, createApiV1Router());

  return app;
}

export function assertProductionConfiguration(): void {
  if (process.env.NODE_ENV !== 'production') return;

  const requiredSecrets = ['SESSION_SIGNING_SECRET', 'PLAYBACK_SIGNING_SECRET'];
  const missing = requiredSecrets.filter((name) => {
    const value = process.env[name]?.trim() || '';
    return value.length < 32;
  });

  const emailPasswordAuthMode = process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED?.trim().toLowerCase() || 'true';
  if (emailPasswordAuthMode !== 'true' && emailPasswordAuthMode !== 'false') {
    missing.push('STREAMX_EMAIL_PASSWORD_AUTH_ENABLED must be true or false');
  }

  if (process.env.PGSSL?.trim().toLowerCase() !== 'true') missing.push('PGSSL=true');
  if (emailPasswordAuthMode === 'true') {
    if (!process.env.RESEND_API_KEY?.trim()) missing.push('RESEND_API_KEY');
    const emailFrom = process.env.STREAMX_EMAIL_FROM?.trim() || '';
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(emailFrom)) {
      missing.push('STREAMX_EMAIL_FROM');
    }
  }

  const ownerEmail = process.env.STREAMX_SUPER_ADMIN_EMAIL?.trim() || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    missing.push('STREAMX_SUPER_ADMIN_EMAIL');
  }

  if (missing.length > 0) {
    throw new Error(
      `Invalid production configuration. Set valid values (signing secrets must be at least 32 characters): ${missing.join(', ')}`,
    );
  }
}

async function startServer() {
  assertProductionConfiguration();
  const app = createApiApp();
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StreamX server listening on http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start StreamX server:', err);
    process.exit(1);
  });
}
