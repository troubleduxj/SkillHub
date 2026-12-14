import type { DbAdapter } from '../db/adapter.js';
import { generateId } from '../utils/crypto.js';

export interface AuditEventInput {
  actorUserId?: string | null;
  actorApiKeyId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_username: string | null;
  actor_api_key_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata_json: string;
  ip_address: string | null;
  created_at: string;
}

export async function recordAudit(db: DbAdapter, event: AuditEventInput): Promise<void> {
  await db.execute(
    `INSERT INTO audit_logs
      (id, actor_user_id, actor_api_key_id, action, target_type, target_id, metadata_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      generateId('aud'),
      event.actorUserId ?? null,
      event.actorApiKeyId ?? null,
      event.action,
      event.targetType,
      event.targetId,
      JSON.stringify(event.metadata ?? {}),
      event.ipAddress ?? null,
      new Date().toISOString(),
    ],
  );
}

export async function listAuditLogs(
  db: DbAdapter,
  options: { action?: string; targetType?: string; page: number; limit: number },
) {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (options.action) {
    where.push('a.action = ?');
    params.push(options.action);
  }
  if (options.targetType) {
    where.push('a.target_type = ?');
    params.push(options.targetType);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const offset = (options.page - 1) * options.limit;

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM audit_logs a ${whereSql}`,
    params,
  );
  const rows = await db.query<AuditLogRow>(
    `SELECT a.*, u.username AS actor_username
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ${whereSql}
     ORDER BY a.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, options.limit, offset],
  );

  return {
    items: rows.map((r) => ({
      id: r.id,
      actor_user_id: r.actor_user_id,
      actor_username: r.actor_username,
      actor_api_key_id: r.actor_api_key_id,
      action: r.action,
      target_type: r.target_type,
      target_id: r.target_id,
      metadata: JSON.parse(r.metadata_json || '{}') as Record<string, unknown>,
      ip_address: r.ip_address,
      created_at: r.created_at,
    })),
    total: Number(countRow?.total ?? 0),
    page: options.page,
    limit: options.limit,
  };
}
