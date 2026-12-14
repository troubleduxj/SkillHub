import type { StorageDriverName } from '../domain/types.js';

export interface RuntimeConfig {
  appEnv: string;
  port: number;
  host: string;
  dataDir: string;
  storageDriver: StorageDriverName;
  corsOrigin: string;
  publicCatalogEnabled: boolean;
  allowSelfRegistration: boolean;
  jwtSecret: string;
  jwtAccessTtlSeconds: number;
  jwtRefreshTtlSeconds: number;
  bootstrapAdminUsername: string;
  bootstrapAdminEmail: string;
  bootstrapAdminPassword: string;
  githubToken: string;
  centralGithubRepo: string;
  centralGithubBranch: string;
  centralGithubToken: string;
}

function parseBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(val.toLowerCase());
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function parseRuntimeConfig(
  raw: Record<string, string | undefined>,
  defaults?: Partial<{ storageDriver: StorageDriverName }>,
): RuntimeConfig {
  const rawDriver = (raw.STORAGE_DRIVER ?? defaults?.storageDriver ?? 'sqlite').toLowerCase();
  const storageDriver: StorageDriverName =
    rawDriver === 'fs' || rawDriver === 'r2' || rawDriver === 'sqlite'
      ? rawDriver
      : defaults?.storageDriver ?? 'sqlite';

  return {
    appEnv: raw.APP_ENV || 'development',
    port: parsePositiveInt(raw.PORT, 8787),
    host: raw.HOST || '0.0.0.0',
    dataDir: raw.DATA_DIR || './data',
    storageDriver,
    corsOrigin: raw.CORS_ORIGIN || '*',
    publicCatalogEnabled: parseBool(raw.PUBLIC_CATALOG_ENABLED, true),
    allowSelfRegistration: parseBool(raw.ALLOW_SELF_REGISTRATION, true),
    jwtSecret:
      raw.JWT_SECRET && raw.JWT_SECRET.length >= 16
        ? raw.JWT_SECRET
        : 'skillhub-dev-insecure-secret-change-in-production',
    jwtAccessTtlSeconds: parsePositiveInt(raw.JWT_ACCESS_TTL_SECONDS, 900),
    jwtRefreshTtlSeconds: parsePositiveInt(raw.JWT_REFRESH_TTL_SECONDS, 604800),
    bootstrapAdminUsername: raw.BOOTSTRAP_ADMIN_USERNAME || 'admin',
    bootstrapAdminEmail: raw.BOOTSTRAP_ADMIN_EMAIL || 'admin@skillhub.local',
    bootstrapAdminPassword: raw.BOOTSTRAP_ADMIN_PASSWORD || '',
    githubToken: raw.GITHUB_TOKEN || '',
    centralGithubRepo: (raw.CENTRAL_GITHUB_REPO || '').trim(),
    centralGithubBranch: (raw.CENTRAL_GITHUB_BRANCH || 'main').trim() || 'main',
    centralGithubToken: (raw.CENTRAL_GITHUB_TOKEN || '').trim(),
  };
}
