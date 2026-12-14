import type { DbAdapter } from '../db/adapter.js';
import { allowedScopesForRole } from '../domain/rbac.js';
import type { ApiKeyScope, AuthActor, UserRole } from '../domain/types.js';
import { generateApiKey, generateId, sha256Hex } from '../utils/crypto.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { recordAudit } from './audit.service.js';

interface ApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  scopes_json: string;
  rate_limit_per_min: number;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface ApiKeyJoinUserRow extends ApiKeyRow {
  username: string;
  role: UserRole;
  user_status: string;
}

export async function createApiKey(
  db: DbAdapter,
  actor: AuthActor,
  input: { name: string; scopes: ApiKeyScope[]; expires_in_days?: number },
  ipAddress?: string | null,
) {
  const validScopes = allowedScopesForRole(actor.role, input.scopes);
  if (validScopes.length === 0) {
    throw badRequest('No permitted scopes requested for your role');
  }

  const generated = await generateApiKey();
  const id = generateId('key');
  const now = new Date();
  const expiresAt = input.expires_in_days
    ? new Date(now.getTime() + input.expires_in_days * 86400 * 1000).toISOString()
    : null;

  await db.execute(
    `INSERT INTO api_keys
      (id, user_id, name, key_prefix, key_hash, scopes_json, rate_limit_per_min, last_used_at, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 120, NULL, ?, NULL, ?)`,
    [
      id,
      actor.userId,
      input.name.trim(),
      generated.prefix,
      generated.hash,
      JSON.stringify(validScopes),
      expiresAt,
      now.toISOString(),
    ],
  );

  await recordAudit(db, {
    actorUserId: actor.userId,
    action: 'api_key.created',
    targetType: 'api_key',
    targetId: id,
    metadata: { name: input.name.trim(), scopes: validScopes, expires_at: expiresAt },
    ipAddress,
  });

  return {
    id,
    name: input.name.trim(),
    key_prefix: generated.prefix,
    api_key: generated.plaintext, // Returned ONLY once upon creation
    scopes: validScopes,
    expires_at: expiresAt,
    created_at: now.toISOString(),
  };
}

export async function listUserApiKeys(db: DbAdapter, userId: string) {
  const rows = await db.query<ApiKeyRow>(
    `SELECT id, user_id, name, key_prefix, scopes_json, rate_limit_per_min,
            last_used_at, expires_at, revoked_at, created_at
     FROM api_keys
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    key_prefix: r.key_prefix,
    scopes: JSON.parse(r.scopes_json) as ApiKeyScope[],
    rate_limit_per_min: r.rate_limit_per_min,
    last_used_at: r.last_used_at,
    expires_at: r.expires_at,
    revoked_at: r.revoked_at,
    created_at: r.created_at,
  }));
}

export async function revokeApiKey(
  db: DbAdapter,
  actor: AuthActor,
  keyId: string,
  ipAddress?: string | null,
): Promise<void> {
  const row = await db.queryOne<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?', [keyId]);
  if (!row) {
    throw notFound('API key not found');
  }
  if (row.user_id !== actor.userId && actor.role !== 'admin') {
    throw forbidden('You can only revoke your own API keys');
  }
  const now = new Date().toISOString();
  await db.execute('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [
    now,
    keyId,
  ]);
  await recordAudit(db, {
    actorUserId: actor.userId,
    action: 'api_key.revoked',
    targetType: 'api_key',
    targetId: keyId,
    metadata: { key_prefix: row.key_prefix },
    ipAddress,
  });
}

export async function authenticateApiKey(db: DbAdapter, rawKey: string): Promise<AuthActor | null> {
  if (!rawKey.startsWith('skh_live_')) return null;
  const hash = await sha256Hex(rawKey);
  const row = await db.queryOne<ApiKeyJoinUserRow>(
    `SELECT k.id, k.user_id, k.name, k.key_prefix, k.scopes_json, k.rate_limit_per_min,
            k.last_used_at, k.expires_at, k.revoked_at, k.created_at,
            u.username, u.role, u.status AS user_status
     FROM api_keys k
     JOIN users u ON u.id = k.user_id
     WHERE k.key_hash = ?`,
    [hash],
  );
  if (!row) return null;
  if (row.revoked_at || row.user_status !== 'active') return null;
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return null;

  await db.execute('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [
    new Date().toISOString(),
    row.id,
  ]);

  return {
    type: 'api_key',
    userId: row.user_id,
    username: row.username,
    role: row.role,
    apiKeyId: row.id,
    scopes: JSON.parse(row.scopes_json) as ApiKeyScope[],
  };
}
