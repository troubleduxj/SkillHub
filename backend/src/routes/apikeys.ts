import { Hono } from 'hono';
import { z } from 'zod';
import { requireUserAuth } from '../middleware/auth.js';
import { createApiKey, listUserApiKeys, revokeApiKey } from '../services/apikey.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest } from '../utils/errors.js';

export const apiKeyRoutes = new Hono<HonoAppEnv>();

apiKeyRoutes.use('*', requireUserAuth);

const createKeySchema = z.object({
  name: z.string().min(2).max(64),
  scopes: z.array(z.enum(['skills:read', 'skills:submit'])).min(1).default(['skills:read']),
  expires_in_days: z.number().int().min(1).max(365).optional(),
});

apiKeyRoutes.get('/', async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const items = await listUserApiKeys(svc.db, actor.userId);
  return c.json({ items });
});

apiKeyRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createKeySchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid API key payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const created = await createApiKey(svc.db, actor, parsed.data, c.get('clientIp'));
  return c.json(created, 201);
});

apiKeyRoutes.delete('/:id', async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  await revokeApiKey(svc.db, actor, c.req.param('id'), c.get('clientIp'));
  return c.json({ ok: true });
});
