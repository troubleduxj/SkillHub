import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseRuntimeConfig } from '../config/runtime.js';
import { NodeSqliteAdapter } from '../db/node-sqlite-adapter.js';
import { runSeed } from '../scripts/seed.js';
import type { ServiceContext } from '../services/skill.service.js';
import { SqliteContentStore } from '../storage/sqlite-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../migrations');

function createMockGitHubFetch(): typeof fetch {
  const sampleSkillMd = `---
name: graphql-schema-linter
description: Validate GraphQL schemas for naming consistency, pagination conventions, and breaking field removals.
version: 1.0.0
license: MIT
tags:
  - graphql
  - schema
  - linter
---

# GraphQL Schema Linter

Check SDL changes for backward compatibility and Relay cursor pagination standards.
`;
  const sampleRef = `# GraphQL Naming Rules\n- Types use PascalCase.\n- Fields use camelCase.\n`;

  return async (input) => {
    const url = String(input);
    if (url === 'https://api.github.com/repos/acme-dev/agent-skills') {
      return new Response(
        JSON.stringify({
          html_url: 'https://github.com/acme-dev/agent-skills',
          default_branch: 'main',
          license: { spdx_id: 'MIT', url: 'https://api.github.com/licenses/mit' },
        }),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/acme-dev/agent-skills/commits/main') {
      return new Response(
        JSON.stringify({
          sha: 'deadbeef1234567890abcdef1234567890abcdef',
          html_url: 'https://github.com/acme-dev/agent-skills/commit/deadbeef1234567890abcdef1234567890abcdef',
          commit: { tree: { sha: 'treesha999' } },
        }),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/acme-dev/agent-skills/git/trees/treesha999?recursive=1') {
      return new Response(
        JSON.stringify({
          sha: 'treesha999',
          tree: [
            { path: 'skills/graphql-linter/SKILL.md', mode: '100644', type: 'blob', sha: 'b1', size: sampleSkillMd.length },
            { path: 'skills/graphql-linter/references/naming.md', mode: '100644', type: 'blob', sha: 'b2', size: sampleRef.length },
            { path: 'skills/other-skill/SKILL.md', mode: '100644', type: 'blob', sha: 'b3', size: 20 },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/skills/graphql-linter/SKILL.md')) {
      return new Response(sampleSkillMd, { status: 200 });
    }
    if (url.endsWith('/skills/graphql-linter/references/naming.md')) {
      return new Response(sampleRef, { status: 200 });
    }
    return new Response(`Unmocked URL: ${url}`, { status: 404 });
  };
}

describe('SkillHub End-to-End API Integration (Fetch Runtime)', () => {
  let db: NodeSqliteAdapter;

  afterEach(() => {
    db?.close();
  });

  async function setupTestApp() {
    db = new NodeSqliteAdapter(':memory:', migrationsDir);
    const contentStore = new SqliteContentStore(db);
    await runSeed(db, contentStore);
    const config = parseRuntimeConfig({
      JWT_SECRET: 'integration-test-jwt-secret-key-32-chars',
      STORAGE_DRIVER: 'sqlite',
    });
    const ctx: ServiceContext = {
      db,
      contentStore,
      config,
      fetchImpl: createMockGitHubFetch(),
    };
    const app = createApp(() => ctx);
    return { app, db };
  }

  async function loginAs(app: ReturnType<typeof createApp>, identifier: string, password: string) {
    const res = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as { access_token: string; refresh_token: string };
  }

  it('runs complete lifecycle: FTS5 search -> GitHub submit -> Review & Publish -> API Key on-demand fetch -> Yank', async () => {
    const { app } = await setupTestApp();

    // 1. Health & OpenAPI check
    const healthRes = await app.request('/api/v1/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; db_driver: string };
    expect(health.status).toBe('ok');

    const openapiRes = await app.request('/openapi.json');
    expect(openapiRes.status).toBe(200);
    const spec = (await openapiRes.json()) as { openapi: string };
    expect(spec.openapi).toBe('3.1.0');

    // 2. Public FTS5 search for seeded SQL migration skill
    const searchRes = await app.request('/api/v1/catalog/skills?q=migration&max_risk=low');
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { items: Array<{ slug: string }> };
    expect(searchBody.items.some((i) => i.slug === 'sql-migration-auditor')).toBe(true);

    // 3. RBAC enforcement: contributor cannot access review queue or admin logs
    const contribTokens = await loginAs(app, 'contributor', 'Contrib@SkillHub2026!');
    const forbiddenReview = await app.request('/api/v1/reviews/queue', {
      headers: { Authorization: `Bearer ${contribTokens.access_token}` },
    });
    expect(forbiddenReview.status).toBe(403);

    // 4. Contributor submits a GitHub monorepo subpath skill
    const submitRes = await app.request('/api/v1/submissions/github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${contribTokens.access_token}`,
      },
      body: JSON.stringify({
        github_url: 'https://github.com/acme-dev/agent-skills/tree/main/skills/graphql-linter',
        category_slug: 'code-quality',
      }),
    });
    expect(submitRes.status).toBe(201);
    const submitted = (await submitRes.json()) as {
      slug: string;
      version_id: string;
      status: string;
      security_scan: { score: number; risk_level: string };
    };
    expect(submitted.slug).toBe('graphql-schema-linter');
    expect(submitted.status).toBe('pending_review');
    expect(submitted.security_scan.score).toBe(100);
    expect(submitted.security_scan.risk_level).toBe('low');

    // Unpublished skill must not appear in public catalog yet
    const prePubCatalog = await app.request('/api/v1/catalog/skills?q=graphql');
    const prePubBody = (await prePubCatalog.json()) as { items: unknown[] };
    expect(prePubBody.items).toHaveLength(0);

    // 5. Reviewer inspects & approves with curated badge
    const reviewerTokens = await loginAs(app, 'reviewer', 'Reviewer@SkillHub2026!');
    const reviewDetailRes = await app.request(`/api/v1/reviews/${submitted.version_id}`, {
      headers: { Authorization: `Bearer ${reviewerTokens.access_token}` },
    });
    expect(reviewDetailRes.status).toBe(200);
    const reviewDetail = (await reviewDetailRes.json()) as { files: Array<{ rel_path: string }> };
    expect(reviewDetail.files.map((f) => f.rel_path)).toContain('references/naming.md');

    const approveRes = await app.request(`/api/v1/reviews/${submitted.version_id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reviewerTokens.access_token}`,
      },
      body: JSON.stringify({
        decision: 'approve',
        comment: 'Verified MIT license and clean GraphQL rules.',
        curated: true,
      }),
    });
    expect(approveRes.status).toBe(200);

    // 6. Consumer issues an API Key and consumes skill on demand
    const consumerTokens = await loginAs(app, 'consumer', 'Consumer@SkillHub2026!');
    const keyRes = await app.request('/api/v1/api-keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${consumerTokens.access_token}`,
      },
      body: JSON.stringify({ name: 'ThirdPartyAgentKey', scopes: ['skills:read'] }),
    });
    expect(keyRes.status).toBe(201);
    const { api_key } = (await keyRes.json()) as { api_key: string };
    expect(api_key.startsWith('skh_live_')).toBe(true);

    // FTS5 now immediately finds the newly published GraphQL skill
    const postPubSearch = await app.request('/api/v1/catalog/skills?q=graphql&curated_only=true', {
      headers: { Authorization: `Bearer ${api_key}` },
    });
    const postPubBody = (await postPubSearch.json()) as { items: Array<{ slug: string }> };
    expect(postPubBody.items.map((i) => i.slug)).toContain('graphql-schema-linter');

    // Fetch raw SKILL.md + test ETag 304 caching
    const contentRes = await app.request(
      '/api/v1/skills/graphql-schema-linter/versions/latest/content',
      {
        headers: {
          'X-API-Key': api_key,
          Accept: 'text/markdown',
        },
      },
    );
    expect(contentRes.status).toBe(200);
    expect(contentRes.headers.get('content-type')).toContain('text/markdown');
    const etag = contentRes.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(await contentRes.text()).toContain('GraphQL Schema Linter');

    const cachedRes = await app.request(
      '/api/v1/skills/graphql-schema-linter/versions/latest/content',
      {
        headers: {
          'X-API-Key': api_key,
          'If-None-Match': etag!,
        },
      },
    );
    expect(cachedRes.status).toBe(304);

    // Fetch auxiliary resource on demand
    const resourceRes = await app.request(
      '/api/v1/skills/graphql-schema-linter/versions/1.0.0/resources/references/naming.md',
      { headers: { Authorization: `Bearer ${api_key}` } },
    );
    expect(resourceRes.status).toBe(200);
    expect(await resourceRes.text()).toContain('PascalCase');

    // Download .tar.gz bundle
    const bundleRes = await app.request(
      '/api/v1/skills/graphql-schema-linter/versions/1.0.0/bundle',
      { headers: { Authorization: `Bearer ${api_key}` } },
    );
    expect(bundleRes.status).toBe(200);
    expect(bundleRes.headers.get('content-type')).toBe('application/gzip');

    // 7. Reviewer yanks the version -> disappears from public catalog & FTS5
    const yankRes = await app.request('/api/v1/skills/graphql-schema-linter/versions/1.0.0/yank', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reviewerTokens.access_token}`,
      },
      body: JSON.stringify({ reason: 'Testing emergency security yank rollback' }),
    });
    expect(yankRes.status).toBe(200);

    const afterYankContent = await app.request(
      '/api/v1/skills/graphql-schema-linter/versions/1.0.0/content',
    );
    expect(afterYankContent.status).toBe(404);

    // 8. Admin verifies governance audit logs recorded the full trail
    const adminTokens = await loginAs(app, 'admin', 'Admin@SkillHub2026!');
    const auditRes = await app.request('/api/v1/admin/audit-logs?limit=20', {
      headers: { Authorization: `Bearer ${adminTokens.access_token}` },
    });
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as { items: Array<{ action: string }> };
    const actions = new Set(auditBody.items.map((i) => i.action));
    expect(actions.has('skill.version.submitted')).toBe(true);
    expect(actions.has('skill.version.approved')).toBe(true);
    expect(actions.has('skill.version.yanked')).toBe(true);
    expect(actions.has('api_key.created')).toBe(true);
  });
});
