import { Hono } from 'hono';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { listAuditLogs, recordAudit } from '../services/audit.service.js';
import { listUsers, updateUserByAdmin } from '../services/auth.service.js';
import { slugify } from '../services/parser.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { generateId } from '../utils/crypto.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

export const adminRoutes = new Hono<HonoAppEnv>();

adminRoutes.use('*', requireRole('admin'));

const updateUserSchema = z.object({
  role: z.enum(['admin', 'reviewer', 'contributor', 'consumer']).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  display_name: z.string().min(1).max(64).optional(),
});

const createCategorySchema = z.object({
  slug: z.string().min(2).max(64).optional(),
  name: z.string().min(2).max(64),
  description: z.string().max(240).default(''),
  sort_order: z.number().int().min(0).max(1000).default(100),
});

const updateCategorySchema = z.object({
  name: z.string().min(2).max(64).optional(),
  description: z.string().max(240).optional(),
  sort_order: z.number().int().min(0).max(1000).optional(),
});

const auditQuerySchema = z.object({
  action: z.string().max(64).optional(),
  target_type: z.string().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

adminRoutes.get('/users', async (c) => {
  const svc = c.get('ctx');
  const items = await listUsers(svc.db);
  return c.json({ items });
});

adminRoutes.patch('/users/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid user update payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const updated = await updateUserByAdmin(
    svc.db,
    actor.userId,
    c.req.param('id'),
    parsed.data,
    c.get('clientIp'),
  );
  return c.json({ user: updated });
});

adminRoutes.post('/categories', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid category payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const slug = slugify(parsed.data.slug || parsed.data.name);

  const existing = await svc.db.queryOne<{ id: string }>(
    'SELECT id FROM categories WHERE slug = ?',
    [slug],
  );
  if (existing) {
    throw conflict(`Category slug "${slug}" already exists`);
  }

  const id = generateId('cat');
  const now = new Date().toISOString();
  await svc.db.execute(
    `INSERT INTO categories (id, slug, name, description, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, slug, parsed.data.name.trim(), parsed.data.description.trim(), parsed.data.sort_order, now],
  );

  await recordAudit(svc.db, {
    actorUserId: actor.userId,
    action: 'admin.category.created',
    targetType: 'category',
    targetId: id,
    metadata: { slug, name: parsed.data.name.trim() },
    ipAddress: c.get('clientIp'),
  });

  return c.json(
    {
      id,
      slug,
      name: parsed.data.name.trim(),
      description: parsed.data.description.trim(),
      sort_order: parsed.data.sort_order,
      created_at: now,
    },
    201,
  );
});

adminRoutes.patch('/categories/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateCategorySchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid category patch payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const id = c.req.param('id');

  const existing = await svc.db.queryOne<{
    id: string;
    slug: string;
    name: string;
    description: string;
    sort_order: number;
    created_at: string;
  }>('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) throw notFound('Category not found');

  const name = parsed.data.name?.trim() ?? existing.name;
  const description = parsed.data.description?.trim() ?? existing.description;
  const sortOrder = parsed.data.sort_order ?? existing.sort_order;

  await svc.db.execute(
    'UPDATE categories SET name = ?, description = ?, sort_order = ? WHERE id = ?',
    [name, description, sortOrder, id],
  );

  await recordAudit(svc.db, {
    actorUserId: actor.userId,
    action: 'admin.category.updated',
    targetType: 'category',
    targetId: id,
    metadata: { name, sort_order: sortOrder },
    ipAddress: c.get('clientIp'),
  });

  return c.json({ ...existing, name, description, sort_order: sortOrder });
});

adminRoutes.get('/mirrors', async (c) => {
  const svc = c.get('ctx');
  const rows = await svc.db.query<{
    id: string;
    skill_slug: string;
    skill_name: string;
    version: string;
    status: string;
    mirror_status: string;
    mirror_repo: string | null;
    mirror_tag: string | null;
    mirror_url: string | null;
    mirror_error: string | null;
    published_at: string | null;
  }>(
    `SELECT v.id, s.slug AS skill_slug, s.name AS skill_name, v.version, v.status,
            v.mirror_status, v.mirror_repo, v.mirror_tag, v.mirror_url, v.mirror_error, v.published_at
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     WHERE v.status IN ('published', 'deprecated')
     ORDER BY v.published_at DESC
     LIMIT 100`,
  );
  return c.json({
    central_repo_configured: Boolean(
      svc.config.centralGithubRepo && svc.config.centralGithubToken,
    ),
    central_github_repo: svc.config.centralGithubRepo || null,
    items: rows,
  });
});

adminRoutes.get('/audit-logs', async (c) => {
  const parsed = auditQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw badRequest('Invalid audit log query', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const result = await listAuditLogs(svc.db, {
    action: parsed.data.action,
    targetType: parsed.data.target_type,
    page: parsed.data.page,
    limit: parsed.data.limit,
  });
  return c.json(result);
});
