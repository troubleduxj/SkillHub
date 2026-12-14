// Cloudflare Workers Entrypoint (Free Tier: Workers + D1 SQLite + Optional R2)

import { createApp } from './app.js';
import { parseRuntimeConfig } from './config/runtime.js';
import type { D1Database, R2Bucket, WorkerExecutionContext } from './db/cf-types.js';
import { D1DatabaseAdapter } from './db/d1-adapter.js';
import { ensureBootstrapData } from './services/auth.service.js';
import type { ServiceContext } from './services/skill.service.js';
import { R2ContentStore } from './storage/r2-store.js';
import { SqliteContentStore } from './storage/sqlite-store.js';

export interface WorkerEnv {
  DB: D1Database;
  SKILL_BUCKET?: R2Bucket;
  [key: string]: unknown;
}

let bootstrapDone = false;

function extractStringVars(env: WorkerEnv): Record<string, string | undefined> {
  const vars: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string') {
      vars[k] = v;
    }
  }
  return vars;
}

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: WorkerExecutionContext): Promise<Response> {
    const config = parseRuntimeConfig(extractStringVars(env), { storageDriver: 'sqlite' });
    const db = new D1DatabaseAdapter(env.DB);
    const contentStore = env.SKILL_BUCKET
      ? new R2ContentStore(env.SKILL_BUCKET)
      : new SqliteContentStore(db);

    if (!bootstrapDone) {
      await ensureBootstrapData(db, config);
      bootstrapDone = true;
    }

    const serviceCtx: ServiceContext = {
      db,
      contentStore,
      config,
    };

    const app = createApp(() => serviceCtx);
    return app.fetch(request);
  },
};
