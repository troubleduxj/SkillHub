import type { MiddlewareHandler } from 'hono';
import type { HonoAppEnv } from '../types/hono.js';
import { AppError } from '../utils/errors.js';

interface BucketState {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, BucketState>();

export function rateLimitMiddleware(limitPerMinute = 180): MiddlewareHandler<HonoAppEnv> {
  return async (c, next) => {
    const actor = c.get('actor');
    const ip = c.get('clientIp') || 'local';
    const key = actor?.apiKeyId ? `key:${actor.apiKeyId}` : actor ? `usr:${actor.userId}` : `ip:${ip}`;
    const now = Date.now();
    const windowMs = 60_000;

    let state = buckets.get(key);
    if (!state || state.resetAt <= now) {
      state = { count: 0, resetAt: now + windowMs };
      buckets.set(key, state);
      // Prevent unbounded memory growth in long-lived servers
      if (buckets.size > 5000) {
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
    }

    state.count++;
    const remaining = Math.max(0, limitPerMinute - state.count);
    c.header('X-RateLimit-Limit', String(limitPerMinute));
    c.header('X-RateLimit-Remaining', String(remaining));
    c.header('X-RateLimit-Reset', String(Math.ceil(state.resetAt / 1000)));

    if (state.count > limitPerMinute) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and retry later.');
    }

    return next();
  };
}
