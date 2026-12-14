// Standalone Node.js 24 / Docker Entrypoint (Zero external DB daemon required)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { parseRuntimeConfig } from './config/runtime.js';
import { NodeSqliteAdapter } from './db/node-sqlite-adapter.js';
import { ensureBootstrapData } from './services/auth.service.js';
import type { ServiceContext } from './services/skill.service.js';
import { FsContentStore } from './storage/fs-store.js';
import { SqliteContentStore } from './storage/sqlite-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

// Load optional .env in backend/ or workspace root using Node 24 native loadEnvFile
for (const candidate of [path.join(backendRoot, '.env'), path.resolve(backendRoot, '..', '.env')]) {
  if (fs.existsSync(candidate) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(candidate);
      break;
    } catch {
      // Ignore malformed optional .env
    }
  }
}

const config = parseRuntimeConfig(process.env as Record<string, string | undefined>, {
  storageDriver: 'fs',
});

const dataDir = path.resolve(backendRoot, config.dataDir);
const dbPath = path.join(dataDir, 'db', 'skillhub.sqlite');
const vaultRoot = path.join(dataDir, 'vault');
const migrationsDir = path.join(backendRoot, 'migrations');

const db = new NodeSqliteAdapter(dbPath, migrationsDir);
const contentStore =
  config.storageDriver === 'sqlite' ? new SqliteContentStore(db) : new FsContentStore(vaultRoot);

await ensureBootstrapData(db, config);

const serviceCtx: ServiceContext = {
  db,
  contentStore,
  config,
};

const app = createApp(() => serviceCtx);

serve(
  {
    fetch: app.fetch,
    port: config.port,
    hostname: config.host,
  },
  (info) => {
    console.log(
      `[SkillHub API] listening on http://${info.address}:${info.port} (db=${db.driverName}, storage=${contentStore.driverName})`,
    );
    console.log(`[SkillHub API] OpenAPI Docs: http://localhost:${info.port}/docs`);
  },
);
