import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { resolveActorMiddleware } from './middleware/auth.js';
import { rateLimitMiddleware } from './middleware/rate-limit.js';
import { buildOpenApiSpec, SWAGGER_UI_HTML } from './openapi.js';
import { adminRoutes } from './routes/admin.js';
import { apiKeyRoutes } from './routes/apikeys.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { healthRoutes } from './routes/health.js';
import { reviewRoutes } from './routes/reviews.js';
import { skillRoutes } from './routes/skills.js';
import { submissionRoutes } from './routes/submissions.js';
import type { ServiceContext } from './services/skill.service.js';
import type { HonoAppEnv } from './types/hono.js';
import { AppError } from './utils/errors.js';

export function createApp(getContext: () => Promise<ServiceContext> | ServiceContext) {
  const app = new Hono<HonoAppEnv>();

  // Inject runtime context (Cloudflare Workers D1/R2 or Node.js SQLite/FS)
  app.use('*', async (c, next) => {
    const ctx = await getContext();
    c.set('ctx', ctx);
    await next();
  });

  // Dynamic CORS respecting CORS_ORIGIN (supports comma-separated origins or '*')
  app.use('*', async (c, next) => {
    const rawOrigin = c.get('ctx').config.corsOrigin;
    const allowedList = rawOrigin
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const corsHandler = cors({
      origin: (origin) => {
        if (allowedList.includes('*')) return origin || '*';
        if (origin && allowedList.includes(origin)) return origin;
        return allowedList[0] ?? '*';
      },
      allowHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'Accept', 'If-None-Match'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      exposeHeaders: [
        'ETag',
        'X-SkillHub-Version',
        'X-SkillHub-SHA256',
        'X-SkillHub-Integrity',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
      ],
      maxAge: 600,
    });
    return corsHandler(c, next);
  });

  // OpenAPI 3.1 Specification & Interactive Swagger UI
  app.get('/openapi.json', (c) => {
    const url = new URL(c.req.url);
    return c.json(buildOpenApiSpec(url.origin));
  });

  app.get('/docs', (c) => c.html(SWAGGER_UI_HTML));

  app.get('/', (c) =>
    c.json({
      service: 'SkillHub API',
      version: '1.0.0',
      docs: '/docs',
      openapi: '/openapi.json',
      health: '/api/v1/health',
      catalog: '/api/v1/catalog/skills',
    }),
  );

  // API v1 middleware
  app.use('/api/v1/*', resolveActorMiddleware);
  app.use('/api/v1/*', rateLimitMiddleware(240));

  // API v1 routes
  app.route('/api/v1/health', healthRoutes);
  app.route('/api/v1/auth', authRoutes);
  app.route('/api/v1/api-keys', apiKeyRoutes);
  app.route('/api/v1', catalogRoutes);
  app.route('/api/v1/skills', skillRoutes);
  app.route('/api/v1/submissions', submissionRoutes);
  app.route('/api/v1/reviews', reviewRoutes);
  app.route('/api/v1/admin', adminRoutes);

  // Uniform JSON error handler
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details !== undefined ? { details: err.details } : {}),
          },
        },
        err.status as 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500,
      );
    }

    console.error('[SkillHub API Error]', err);
    return c.json(
      {
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        },
      },
      500,
    );
  });

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: `Route not found: ${c.req.method} ${c.req.path}`,
        },
      },
      404,
    ),
  );

  return app;
}
