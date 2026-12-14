import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseRuntimeConfig } from '../config/runtime.js';
import { NodeSqliteAdapter } from '../db/node-sqlite-adapter.js';
import { runSeed } from '../scripts/seed.js';
import { mirrorVersionToCentralGitHub } from '../services/mirror.service.js';
import { SqliteContentStore } from '../storage/sqlite-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../migrations');

describe('Central Curated GitHub Mirror Service', () => {
  it('gracefully falls back to local_archived when central GitHub repo is unconfigured', async () => {
    const db = new NodeSqliteAdapter(':memory:', migrationsDir);
    const store = new SqliteContentStore(db);
    await runSeed(db, store);

    const ver = await db.queryOne<{ id: string }>(
      "SELECT id FROM skill_versions WHERE status = 'published' LIMIT 1",
    );
    const cfg = parseRuntimeConfig({});
    const res = await mirrorVersionToCentralGitHub(db, store, cfg, ver!.id);
    expect(res.status).toBe('local_archived');
    db.close();
  });

  it('commits version files and creates immutable tag via GitHub Git Data API', async () => {
    const db = new NodeSqliteAdapter(':memory:', migrationsDir);
    const store = new SqliteContentStore(db);
    await runSeed(db, store);

    const ver = await db.queryOne<{ id: string }>(
      `SELECT v.id FROM skill_versions v
       JOIN skills s ON s.id = v.skill_id
       WHERE s.slug = 'openapi-contract-reviewer'`,
    );

    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push(`${method} ${url}`);

      if (url.endsWith('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'basecommit111' } }), { status: 200 });
      }
      if (url.endsWith('/git/commits/basecommit111')) {
        return new Response(JSON.stringify({ tree: { sha: 'basetree222' } }), { status: 200 });
      }
      if (url.endsWith('/git/blobs')) {
        return new Response(JSON.stringify({ sha: `blob_${calls.length}` }), { status: 201 });
      }
      if (url.endsWith('/git/trees')) {
        return new Response(JSON.stringify({ sha: 'newtree333' }), { status: 201 });
      }
      if (url.endsWith('/git/commits')) {
        return new Response(JSON.stringify({ sha: 'newcommit444' }), { status: 201 });
      }
      if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
        return new Response(JSON.stringify({ object: { sha: 'newcommit444' } }), { status: 200 });
      }
      if (url.endsWith('/git/refs') && method === 'POST') {
        return new Response(JSON.stringify({ ref: 'refs/tags/skill/openapi-contract-reviewer@2.0.1' }), {
          status: 201,
        });
      }
      return new Response('Not mocked', { status: 404 });
    };

    const cfg = parseRuntimeConfig({
      CENTRAL_GITHUB_REPO: 'skillhub-org/curated-registry',
      CENTRAL_GITHUB_BRANCH: 'main',
      CENTRAL_GITHUB_TOKEN: 'ghp_mock_token',
    });

    const result = await mirrorVersionToCentralGitHub(db, store, cfg, ver!.id, null, mockFetch);
    expect(result.status).toBe('mirrored');
    expect(result.mirror_commit_sha).toBe('newcommit444');
    expect(result.mirror_tag).toBe('skill/openapi-contract-reviewer@2.0.1');
    expect(calls.some((c) => c.startsWith('POST https://api.github.com/repos/skillhub-org/curated-registry/git/refs'))).toBe(true);
    db.close();
  });
});
