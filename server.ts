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

async function startServer() {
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
