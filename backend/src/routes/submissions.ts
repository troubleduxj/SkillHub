import { Hono } from 'hono';
import { z } from 'zod';
import { requireSubmitAccess, requireUserAuth } from '../middleware/auth.js';
import { listMySubmissions, submitSkillFromGitHub } from '../services/skill.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest } from '../utils/errors.js';

export const submissionRoutes = new Hono<HonoAppEnv>();

const githubSubmissionSchema = z.object({
  github_url: z.string().url(),
  subpath: z.string().max(240).optional(),
  ref: z.string().max(120).optional(),
  version: z.string().max(48).optional(),
  category_slug: z.string().max(64).optional(),
  tags: z.array(z.string().max(32)).max(10).optional(),
  source_type: z.enum(['github_external', 'github_central']).optional(),
});

submissionRoutes.post('/github', requireSubmitAccess, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = githubSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid GitHub submission payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const result = await submitSkillFromGitHub(svc, actor, parsed.data, c.get('clientIp'));
  return c.json(result, 201);
});

submissionRoutes.get('/mine', requireUserAuth, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const items = await listMySubmissions(svc.db, actor.userId);
  return c.json({ items });
});
