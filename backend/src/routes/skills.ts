import { Hono } from 'hono';
import { z } from 'zod';
import { canReviewSkills } from '../domain/rbac.js';
import {
  requireCatalogReadAccess,
  requireReviewer,
  requireSubmitAccess,
} from '../middleware/auth.js';
import { mirrorVersionToCentralGitHub } from '../services/mirror.service.js';
import { setPublishedVersionLifecycle } from '../services/review.service.js';
import {
  buildVersionBundle,
  fetchVersionResource,
  fetchVersionSkillContent,
  getSkillDetail,
  getVersionDetails,
  resolveSkillVersion,
  syncSkillFromUpstream,
} from '../services/skill.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { badRequest } from '../utils/errors.js';

export const skillRoutes = new Hono<HonoAppEnv>();

const syncSchema = z.object({
  ref: z.string().max(120).optional(),
  version: z.string().max(50).optional(),
});

const lifecycleSchema = z.object({
  reason: z.string().min(3).max(500),
});

// --- Public / Agent Consumption Endpoints ---

skillRoutes.get('/:slug', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  const includeUnpublished = Boolean(actor?.type === 'user' && canReviewSkills(actor.role));
  const detail = await getSkillDetail(svc.db, c.req.param('slug'), includeUnpublished);
  return c.json(detail);
});

skillRoutes.get('/:slug/versions', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  const includeUnpublished = Boolean(actor?.type === 'user' && canReviewSkills(actor.role));
  const detail = await getSkillDetail(svc.db, c.req.param('slug'), includeUnpublished);
  return c.json({
    skill_slug: detail.slug,
    latest_version: detail.latest_version?.version ?? null,
    items: detail.versions,
  });
});

skillRoutes.get('/:slug/versions/:version', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  const includeUnpublished = Boolean(actor?.type === 'user' && canReviewSkills(actor.role));
  const data = await getVersionDetails(
    svc.db,
    c.req.param('slug'),
    c.req.param('version'),
    includeUnpublished,
  );
  return c.json(data);
});

skillRoutes.get('/:slug/versions/:version/content', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  const includeUnpublished = Boolean(actor?.type === 'user' && canReviewSkills(actor.role));
  const requestedVersion = c.req.param('version');
  const result = await fetchVersionSkillContent(
    svc.db,
    svc.contentStore,
    c.req.param('slug'),
    requestedVersion,
    includeUnpublished,
  );

  const cacheControl =
    requestedVersion === 'latest'
      ? 'public, max-age=60, must-revalidate'
      : 'public, max-age=31536000, immutable';

  const ifNoneMatch = c.req.header('if-none-match');
  if (ifNoneMatch && ifNoneMatch.trim() === result.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: result.etag,
        'Cache-Control': cacheControl,
        'X-SkillHub-Version': result.version,
        'X-SkillHub-Integrity': result.integrity_sha256,
      },
    });
  }

  const accept = (c.req.header('accept') || '').toLowerCase();
  const format = (c.req.query('format') || '').toLowerCase();

  if (format === 'raw' || format === 'markdown' || (accept.includes('text/markdown') && !accept.includes('application/json'))) {
    return new Response(result.markdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        ETag: result.etag,
        'Cache-Control': cacheControl,
        'X-SkillHub-Version': result.version,
        'X-SkillHub-SHA256': result.sha256,
        'X-SkillHub-Integrity': result.integrity_sha256,
      },
    });
  }

  c.header('ETag', result.etag);
  c.header('Cache-Control', cacheControl);
  c.header('X-SkillHub-Version', result.version);
  c.header('X-SkillHub-Integrity', result.integrity_sha256);

  return c.json({
    skill_slug: result.skill_slug,
    version: result.version,
    status: result.status,
    integrity_sha256: result.integrity_sha256,
    sha256: result.sha256,
    frontmatter: result.frontmatter,
    content: result.markdown,
    resources: result.resources,
  });
});

skillRoutes.get('/:slug/versions/:version/resources/*', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  const includeUnpublished = Boolean(actor?.type === 'user' && canReviewSkills(actor.role));
  const requestedVersion = c.req.param('version');

  const marker = '/resources/';
  const rawIdx = c.req.path.indexOf(marker);
  if (rawIdx === -1) {
    throw badRequest('Missing resource path');
  }
  const encodedTail = c.req.path.slice(rawIdx + marker.length);
  const relPath = encodedTail
    .split('/')
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        throw badRequest('Malformed URL encoding in resource path');
      }
    })
    .join('/');

  const file = await fetchVersionResource(
    svc.db,
    svc.contentStore,
    c.req.param('slug'),
    requestedVersion,
    relPath,
    includeUnpublished,
  );

  const cacheControl =
    requestedVersion === 'latest'
      ? 'public, max-age=60, must-revalidate'
      : 'public, max-age=31536000, immutable';

  const ifNoneMatch = c.req.header('if-none-match');
  if (ifNoneMatch && ifNoneMatch.trim() === file.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: file.etag,
        'Cache-Control': cacheControl,
        'X-SkillHub-SHA256': file.sha256,
      },
    });
  }

  const body = new Uint8Array(file.content.byteLength);
  body.set(file.content);

  return new Response(body.buffer, {
    status: 200,
    headers: {
      'Content-Type': file.mime_type,
      'Content-Length': String(file.size_bytes),
      ETag: file.etag,
      'Cache-Control': cacheControl,
      'X-SkillHub-Version': file.version,
      'X-SkillHub-SHA256': file.sha256,
    },
  });
});

skillRoutes.get('/:slug/versions/:version/bundle', requireCatalogReadAccess, async (c) => {
  const svc = c.get('ctx');
  const bundle = await buildVersionBundle(
    svc.db,
    svc.contentStore,
    c.req.param('slug'),
    c.req.param('version'),
  );

  const body = new Uint8Array(bundle.bytes.byteLength);
  body.set(bundle.bytes);

  return new Response(body.buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${bundle.filename}"`,
      'Content-Length': String(body.byteLength),
      'X-SkillHub-Integrity': bundle.integrity_sha256,
      'Cache-Control': 'public, max-age=3600',
    },
  });
});

// --- Contributor / Reviewer Lifecycle & Sync Endpoints ---

skillRoutes.post('/:slug/sync', requireSubmitAccess, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = syncSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('Invalid sync payload', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const result = await syncSkillFromUpstream(
    svc,
    actor,
    c.req.param('slug'),
    parsed.data,
    c.get('clientIp'),
  );
  return c.json(result, result.up_to_date ? 200 : 201);
});

skillRoutes.post('/:slug/versions/:version/mirror', requireReviewer, async (c) => {
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const version = await resolveSkillVersion(
    svc.db,
    c.req.param('slug'),
    c.req.param('version'),
    true,
  );
  const result = await mirrorVersionToCentralGitHub(
    svc.db,
    svc.contentStore,
    svc.config,
    version.id,
    actor.userId,
    svc.fetchImpl,
  );
  return c.json(result);
});

skillRoutes.post('/:slug/versions/:version/deprecate', requireReviewer, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = lifecycleSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('A deprecation reason (3-500 chars) is required', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const result = await setPublishedVersionLifecycle(
    svc,
    actor,
    c.req.param('slug'),
    c.req.param('version'),
    'deprecate',
    parsed.data.reason,
    c.get('clientIp'),
  );
  return c.json(result);
});

skillRoutes.post('/:slug/versions/:version/yank', requireReviewer, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = lifecycleSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('A yank reason (3-500 chars) is required', parsed.error.flatten());
  }
  const svc = c.get('ctx');
  const actor = c.get('actor')!;
  const result = await setPublishedVersionLifecycle(
    svc,
    actor,
    c.req.param('slug'),
    c.req.param('version'),
    'yank',
    parsed.data.reason,
    c.get('clientIp'),
  );
  return c.json(result);
});
