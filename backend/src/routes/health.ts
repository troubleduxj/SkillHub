import { Hono } from 'hono';
import type { HonoAppEnv } from '../types/hono.js';

export const healthRoutes = new Hono<HonoAppEnv>();

healthRoutes.get('/', async (c) => {
  const svc = c.get('ctx');
  const dbOk = await svc.db.healthCheck();
  return c.json(
    {
      status: dbOk ? 'ok' : 'degraded',
      service: 'skillhub-api',
      version: '1.0.0',
      db_driver: svc.db.driverName,
      storage_driver: svc.contentStore.driverName,
      central_mirror_configured: Boolean(
        svc.config.centralGithubRepo && svc.config.centralGithubToken,
      ),
      timestamp: new Date().toISOString(),
    },
    dbOk ? 200 : 503,
  );
});
