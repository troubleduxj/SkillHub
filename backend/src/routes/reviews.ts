import { Hono } from 'hono';
import { z } from 'zod';
import { requireReviewer } from '../middleware/auth.js';
import {
  getReviewDetail,
  listReviewQueue,
  submitReviewDecision,
} from '../services/review.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest } from '../utils/errors.js';

export const reviewRoutes = new Hono<HonoAppEnv>();

reviewRoutes.use('*', requireReviewer);

const queueQuerySchema = z.object({
  status: z
    .enum(['pending_review', 'changes_requested', 'rejected', 'published', 'deprecated', 'yanked'])
    .optional(),
  risk_level: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const decisionSchema = z.object({
  decision: z.enum(['approve', 'request_changes', 'reject']),
  comment: z.string().min(3).max(1000),
  curated: z.boolean().optional(),
  trigger_mirror: z.boolean().optional(),
  acknowledge_critical_risk: z.boolean().optional(),
});

reviewRoutes.get('/queue', async (c) => {
  const parsed = queueQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw badRequest('Invalid review queue query', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await listReviewQueue(svc.db, {
    status: parsed.data.status,
    riskLevel: parsed.data.risk_level,
    page: parsed.data.page,
    limit: parsed.data.limit,
  });
  return c.json(result);
});

reviewRoutes.get('/:versionId', async (c) => {
  const svc = c.get('ctx');
  const detail = await getReviewDetail(svc.db, svc.contentStore, c.req.param('versionId'));
  return c.json(detail);
});

reviewRoutes.post('/:versionId/decision', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid review decision payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const result = await submitReviewDecision(
    svc,
    actor,
    c.req.param('versionId'),
    parsed.data,
    c.get('clientIp'),
  );
  return c.json(result);
});
