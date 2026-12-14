import type { MiddlewareHandler } from 'hono';
import { canReviewSkills, canSubmitSkills, hasMinRole } from '../domain/rbac.js';
import type { UserRole } from '../domain/types.js';
import { authenticateApiKey } from '../services/apikey.service.js';
import type { HonoAppEnv } from '../types/hono.js';
import { verifyJwt } from '../utils/crypto.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export function extractClientIp(headers: Headers): string | null {
  return (
    headers.get('cf-connecting-ip') ||
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    headers.get('x-real-ip') ||
    null
  );
}

export const resolveActorMiddleware: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  const svc = c.get('ctx');
  c.set('clientIp', extractClientIp(c.req.raw.headers));
  c.set('actor', null);

  const apiKeyHeader = c.req.header('x-api-key')?.trim();
  const authHeader = c.req.header('authorization')?.trim();

  if (apiKeyHeader) {
    const actor = await authenticateApiKey(svc.db, apiKeyHeader);
    if (!actor) {
      throw unauthorized('Invalid, expired, or revoked API key', 'INVALID_API_KEY');
    }
    c.set('actor', actor);
    return next();
  }

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith('skh_live_')) {
      const actor = await authenticateApiKey(svc.db, token);
      if (!actor) {
        throw unauthorized('Invalid, expired, or revoked API key', 'INVALID_API_KEY');
      }
      c.set('actor', actor);
      return next();
    }

    const payload = await verifyJwt(token, svc.config.jwtSecret);
    if (!payload) {
      throw unauthorized('Invalid or expired access token', 'INVALID_TOKEN');
    }
    const user = await svc.db.queryOne<{ id: string; username: string; role: UserRole; status: string }>(
      'SELECT id, username, role, status FROM users WHERE id = ?',
      [payload.sub],
    );
    if (!user || user.status !== 'active') {
      throw unauthorized('User session is no longer active');
    }
    c.set('actor', {
      type: 'user',
      userId: user.id,
      username: user.username,
      role: user.role,
      scopes: ['skills:read', 'skills:submit'],
    });
  }

  return next();
};

export const requireAuth: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  if (!c.get('actor')) {
    throw unauthorized('Authentication required');
  }
  return next();
};

export const requireUserAuth: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  const actor = c.get('actor');
  if (!actor) {
    throw unauthorized('User authentication required');
  }
  if (actor.type !== 'user') {
    throw forbidden('This operation requires interactive user authentication rather than an API key');
  }
  return next();
};

export function requireRole(minRole: UserRole): MiddlewareHandler<HonoAppEnv> {
  return async (c, next) => {
    const actor = c.get('actor');
    if (!actor) {
      throw unauthorized('Authentication required');
    }
    if (actor.type !== 'user') {
      throw forbidden('Governance endpoints require user session authentication');
    }
    if (!hasMinRole(actor.role, minRole)) {
      throw forbidden(`Role "${minRole}" or higher is required`);
    }
    return next();
  };
}

export const requireReviewer: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  const actor = c.get('actor');
  if (!actor) throw unauthorized('Authentication required');
  if (actor.type !== 'user' || !canReviewSkills(actor.role)) {
    throw forbidden('Reviewer or Admin role is required');
  }
  return next();
};

export const requireSubmitAccess: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  const actor = c.get('actor');
  if (!actor) throw unauthorized('Authentication required to submit skills');
  if (!canSubmitSkills(actor.role)) {
    throw forbidden('Contributor role or higher is required to submit skills');
  }
  if (actor.type === 'api_key' && !actor.scopes.includes('skills:submit')) {
    throw forbidden('API key is missing required scope: skills:submit');
  }
  return next();
};

export const requireCatalogReadAccess: MiddlewareHandler<HonoAppEnv> = async (c, next) => {
  const svc = c.get('ctx');
  const actor = c.get('actor');
  if (!svc.config.publicCatalogEnabled && !actor) {
    throw unauthorized('Catalog requires API key or user authentication');
  }
  if (actor && actor.type === 'api_key' && !actor.scopes.includes('skills:read')) {
    throw forbidden('API key is missing required scope: skills:read');
  }
  return next();
};
