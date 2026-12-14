import { Hono } from 'hono';
import { z } from 'zod';
import { requireUserAuth } from '../middleware/auth.js';
import {
  getUserById,
  loginUser,
  logoutSession,
  refreshAuthSession,
  registerUser,
} from '../services/auth.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest, notFound } from '../utils/errors.js';

export const authRoutes = new Hono<HonoAppEnv>();

const registerSchema = z.object({
  username: z.string().min(3).max(32),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  display_name: z.string().min(1).max(64).optional(),
});

const loginSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(10),
});

authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid registration payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await registerUser(svc.db, svc.config, parsed.data, c.get('clientIp'));
  return c.json(result, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid login payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await loginUser(svc.db, svc.config, parsed.data, c.get('clientIp'));
  return c.json(result);
});

authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = refreshSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid refresh token payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await refreshAuthSession(svc.db, svc.config, parsed.data.refresh_token);
  return c.json(result);
});

authRoutes.post('/logout', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = refreshSchema.safeParse(body);
  if (parsed.success) {
    const svc = c.get('ctx');
    await logoutSession(svc.db, parsed.data.refresh_token);
  }
  return c.json({ ok: true });
});

authRoutes.get('/me', requireUserAuth, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const user = await getUserById(svc.db, actor.userId);
  if (!user) throw notFound('User not found');
  return c.json({ user });
});
