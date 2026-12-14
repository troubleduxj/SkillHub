import { Hono } from 'hono';
import { z } from 'zod';
import { requireCatalogReadAccess } from '../middleware/auth.js';
import { searchCatalog } from '../services/skill.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest } from '../utils/errors.js';

export const catalogRoutes = new Hono<HonoAppEnv>();

catalogRoutes.use('*', requireCatalogReadAccess);

const searchQuerySchema = z.object({
  q: z.string().max(120).optional(),
  category: z.string().max(64).optional(),
  tag: z.string().max(64).optional(),
  license: z.string().max(64).optional(),
  max_risk: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  curated_only: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  sort: z.enum(['relevance', 'popular', 'updated', 'newest']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

catalogRoutes.get('/catalog/skills', async (c) => {
  const parsed = searchQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw badRequest('Invalid catalog query parameters', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await searchCatalog(svc.db, parsed.data);
  return c.json(result);
});

catalogRoutes.get('/categories', async (c) => {
  const svc = c.get('ctx');
  const rows = await svc.db.query<{
    id: string;
    slug: string;
    name: string;
    description: string;
    sort_order: number;
    skill_count: number;
  }>(
    `SELECT c.id, c.slug, c.name, c.description, c.sort_order,
            COUNT(s.id) AS skill_count
     FROM categories c
     LEFT JOIN skills s
       ON s.category_id = c.id
      AND s.status = 'active'
      AND s.latest_published_version_id IS NOT NULL
     GROUP BY c.id
     ORDER BY c.sort_order ASC, c.name ASC`,
  );
  return c.json({ items: rows });
});

catalogRoutes.get('/tags', async (c) => {
  const svc = c.get('ctx');
  const rows = await svc.db.query<{ tag: string; skill_count: number }>(
    `SELECT st.tag, COUNT(DISTINCT st.skill_id) AS skill_count
     FROM skill_tags st
     JOIN skills s ON s.id = st.skill_id
     WHERE s.status = 'active' AND s.latest_published_version_id IS NOT NULL
     GROUP BY st.tag
     ORDER BY skill_count DESC, st.tag ASC
     LIMIT 40`,
  );
  return c.json({ items: rows });
});
