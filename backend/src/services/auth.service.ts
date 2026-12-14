import type { RuntimeConfig } from '../config/runtime.js';
import type { DbAdapter } from '../db/adapter.js';
import type { PublicUser, UserRecord, UserRole, UserStatus } from '../domain/types.js';
import {
  generateId,
  generateRefreshToken,
  hashPassword,
  sha256Hex,
  signJwt,
  verifyPassword,
} from '../utils/crypto.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../utils/errors.js';
import { recordAudit } from './audit.service.js';

export const DEFAULT_CATEGORIES = [
  {
    slug: 'code-quality',
    name: 'Code Quality & Review',
    description: 'Code review checklists, refactoring patterns, and architecture standards',
    sort_order: 10,
  },
  {
    slug: 'devops-infra',
    name: 'DevOps & Infrastructure',
    description: 'Container hardening, CI/CD, observability, and cloud reliability guides',
    sort_order: 20,
  },
  {
    slug: 'database-sql',
    name: 'Database & SQL',
    description: 'Schema design, zero-downtime migrations, indexing, and query diagnostics',
    sort_order: 30,
  },
  {
    slug: 'security-audit',
    name: 'Security & Compliance',
    description: 'Threat modeling, secret hygiene, dependency audits, and secure coding',
    sort_order: 40,
  },
  {
    slug: 'testing-qa',
    name: 'Testing & QA',
    description: 'Contract tests, property testing, accessibility checks, and regression workflows',
    sort_order: 50,
  },
  {
    slug: 'documentation',
    name: 'Documentation & Ops',
    description: 'RFC writing, incident postmortems, OpenAPI docs, and changelogs',
    sort_order: 60,
  },
];

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    display_name: user.display_name,
    role: user.role,
    status: user.status,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

export async function ensureBootstrapData(db: DbAdapter, config: RuntimeConfig): Promise<void> {
  const now = new Date().toISOString();

  // Ensure baseline categories exist when catalog is brand new
  const catCount = await db.queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM categories');
  if (Number(catCount?.total ?? 0) === 0) {
    await db.batch(
      DEFAULT_CATEGORIES.map((c) => ({
        sql: `INSERT OR IGNORE INTO categories (id, slug, name, description, sort_order, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [generateId('cat'), c.slug, c.name, c.description, c.sort_order, now],
      })),
    );
  }

  // Bootstrap initial admin once if users table is empty and password is provided
  if (config.bootstrapAdminPassword) {
    const userCount = await db.queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM users');
    if (Number(userCount?.total ?? 0) === 0) {
      const passwordHash = await hashPassword(config.bootstrapAdminPassword);
      await db.execute(
        `INSERT OR IGNORE INTO users
          (id, username, email, password_hash, display_name, role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'admin', 'active', ?, ?)`,
        [
          generateId('usr'),
          config.bootstrapAdminUsername.toLowerCase(),
          config.bootstrapAdminEmail.toLowerCase(),
          passwordHash,
          'Platform Administrator',
          now,
          now,
        ],
      );
    }
  }
}

async function issueAuthTokens(db: DbAdapter, config: RuntimeConfig, user: UserRecord) {
  const accessToken = await signJwt(
    {
      sub: user.id,
      username: user.username,
      role: user.role,
    },
    config.jwtSecret,
    config.jwtAccessTtlSeconds,
  );

  const refresh = await generateRefreshToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.jwtRefreshTtlSeconds * 1000);

  await db.execute(
    `INSERT INTO sessions (id, user_id, refresh_token_hash, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`,
    [generateId('ses'), user.id, refresh.hash, expiresAt.toISOString(), now.toISOString()],
  );

  return {
    access_token: accessToken,
    refresh_token: refresh.plaintext,
    token_type: 'Bearer' as const,
    expires_in: config.jwtAccessTtlSeconds,
    user: toPublicUser(user),
  };
}

export async function registerUser(
  db: DbAdapter,
  config: RuntimeConfig,
  input: { username: string; email: string; password: string; display_name?: string },
  ipAddress?: string | null,
) {
  if (!config.allowSelfRegistration) {
    throw forbidden('Self registration is disabled by platform administrator');
  }

  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  const displayName = (input.display_name || username).trim();

  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username)) {
    throw badRequest('Username must be 3-32 lowercase alphanumeric characters, underscores, or hyphens');
  }

  const existing = await db.queryOne<{ id: string }>(
    'SELECT id FROM users WHERE username = ? OR email = ?',
    [username, email],
  );
  if (existing) {
    throw conflict('Username or email is already registered');
  }

  const now = new Date().toISOString();
  const userId = generateId('usr');
  const passwordHash = await hashPassword(input.password);

  // First user ever becomes admin if no bootstrap admin ran; subsequent signups default to contributor
  const countRow = await db.queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM users');
  const role: UserRole = Number(countRow?.total ?? 0) === 0 ? 'admin' : 'contributor';

  await db.execute(
    `INSERT INTO users
      (id, username, email, password_hash, display_name, role, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [userId, username, email, passwordHash, displayName, role, now, now],
  );

  const user = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) throw new Error('Failed to load created user');

  await recordAudit(db, {
    actorUserId: user.id,
    action: 'user.registered',
    targetType: 'user',
    targetId: user.id,
    metadata: { username: user.username, role: user.role },
    ipAddress,
  });

  return issueAuthTokens(db, config, user);
}

export async function loginUser(
  db: DbAdapter,
  config: RuntimeConfig,
  input: { identifier: string; password: string },
  ipAddress?: string | null,
) {
  const ident = input.identifier.trim().toLowerCase();
  const user = await db.queryOne<UserRecord>(
    'SELECT * FROM users WHERE username = ? OR email = ?',
    [ident, ident],
  );
  if (!user) {
    throw unauthorized('Invalid username/email or password', 'INVALID_CREDENTIALS');
  }
  if (user.status !== 'active') {
    throw forbidden('Account has been disabled');
  }

  const valid = await verifyPassword(input.password, user.password_hash);
  if (!valid) {
    throw unauthorized('Invalid username/email or password', 'INVALID_CREDENTIALS');
  }

  await recordAudit(db, {
    actorUserId: user.id,
    action: 'user.login',
    targetType: 'user',
    targetId: user.id,
    ipAddress,
  });

  return issueAuthTokens(db, config, user);
}

export async function refreshAuthSession(
  db: DbAdapter,
  config: RuntimeConfig,
  refreshToken: string,
) {
  const tokenHash = await sha256Hex(refreshToken);
  const session = await db.queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    revoked_at: string | null;
  }>('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE refresh_token_hash = ?', [
    tokenHash,
  ]);

  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    throw unauthorized('Refresh token is invalid or expired', 'INVALID_REFRESH_TOKEN');
  }

  const user = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [session.user_id]);
  if (!user || user.status !== 'active') {
    throw unauthorized('User account unavailable');
  }

  await db.execute('UPDATE sessions SET revoked_at = ? WHERE id = ?', [
    new Date().toISOString(),
    session.id,
  ]);

  return issueAuthTokens(db, config, user);
}

export async function logoutSession(db: DbAdapter, refreshToken: string): Promise<void> {
  const tokenHash = await sha256Hex(refreshToken);
  await db.execute(
    'UPDATE sessions SET revoked_at = ? WHERE refresh_token_hash = ? AND revoked_at IS NULL',
    [new Date().toISOString(), tokenHash],
  );
}

export async function getUserById(db: DbAdapter, userId: string): Promise<PublicUser | null> {
  const user = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [userId]);
  return user ? toPublicUser(user) : null;
}

export async function listUsers(db: DbAdapter): Promise<PublicUser[]> {
  const rows = await db.query<UserRecord>('SELECT * FROM users ORDER BY created_at DESC');
  return rows.map(toPublicUser);
}

export async function updateUserByAdmin(
  db: DbAdapter,
  adminUserId: string,
  targetUserId: string,
  patch: { role?: UserRole; status?: UserStatus; display_name?: string },
  ipAddress?: string | null,
): Promise<PublicUser> {
  const existing = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [targetUserId]);
  if (!existing) {
    throw notFound('User not found');
  }

  if (existing.id === adminUserId && (patch.status === 'disabled' || (patch.role && patch.role !== 'admin'))) {
    throw badRequest('Administrators cannot demote or disable their own account');
  }

  const nextRole = patch.role ?? existing.role;
  const nextStatus = patch.status ?? existing.status;
  const nextDisplayName = patch.display_name?.trim() || existing.display_name;
  const now = new Date().toISOString();

  await db.execute(
    `UPDATE users SET role = ?, status = ?, display_name = ?, updated_at = ? WHERE id = ?`,
    [nextRole, nextStatus, nextDisplayName, now, targetUserId],
  );

  if (nextStatus === 'disabled') {
    await db.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
      now,
      targetUserId,
    ]);
  }

  await recordAudit(db, {
    actorUserId: adminUserId,
    action: 'admin.user.updated',
    targetType: 'user',
    targetId: targetUserId,
    metadata: {
      previous_role: existing.role,
      new_role: nextRole,
      previous_status: existing.status,
      new_status: nextStatus,
    },
    ipAddress,
  });

  const updated = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [targetUserId]);
  return toPublicUser(updated!);
}
