import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NodeSqliteAdapter } from '../db/node-sqlite-adapter.js';
import type { VersionManifest } from '../domain/types.js';
import { makeStoragePrefix, normalizeRelPath } from '../storage/content-store.js';
import { FsContentStore } from '../storage/fs-store.js';
import { SqliteContentStore } from '../storage/sqlite-store.js';
import { createTarGz } from '../storage/targz.js';
import { sha256Hex } from '../utils/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../migrations');
const enc = new TextEncoder();

describe('ContentStore (SQLite D1 mode & FS Vault mode) + tar.gz', () => {
  it('blocks path traversal and absolute paths deterministically', () => {
    expect(() => normalizeRelPath('../secret.txt')).toThrow();
    expect(() => normalizeRelPath('references/../../etc/passwd')).toThrow();
    expect(() => normalizeRelPath('/etc/passwd')).toThrow();
    expect(() => normalizeRelPath('C:\\Windows\\System32')).toThrow();
    expect(normalizeRelPath('references/guide.md')).toBe('references/guide.md');
  });

  it('stores and retrieves immutable skill files in SqliteContentStore (D1 compatible)', async () => {
    const db = new NodeSqliteAdapter(':memory:', migrationsDir);
    const store = new SqliteContentStore(db);
    const content = enc.encode('# Demo Skill\nHello');
    const sha = await sha256Hex(content);
    const prefix = makeStoragePrefix('demo-skill', '1.0.0');

    const manifest: VersionManifest = {
      schema_version: '1.0',
      skill_slug: 'demo-skill',
      version: '1.0.0',
      integrity_sha256: sha,
      generated_at: new Date().toISOString(),
      frontmatter: { name: 'demo-skill', description: 'Demo' },
      provenance: {
        github_owner: 'org',
        github_repo: 'repo',
        github_url: 'https://github.com/org/repo',
        github_subpath: '',
        upstream_ref: 'main',
        upstream_commit_sha: '1234567890abcdef',
        license_spdx: 'MIT',
      },
      files: [
        {
          rel_path: 'SKILL.md',
          file_kind: 'skill_md',
          mime_type: 'text/markdown; charset=utf-8',
          size_bytes: content.byteLength,
          sha256: sha,
        },
      ],
    };

    await store.putVersion(prefix, manifest, [
      {
        relPath: 'SKILL.md',
        content,
        mimeType: 'text/markdown; charset=utf-8',
        sha256: sha,
        sizeBytes: content.byteLength,
      },
    ]);

    const fetched = await store.getFile(prefix, 'SKILL.md');
    expect(fetched).not.toBeNull();
    expect(new TextDecoder().decode(fetched!.content)).toBe('# Demo Skill\nHello');
    expect(fetched!.sha256).toBe(sha);

    const loadedManifest = await store.getManifest(prefix);
    expect(loadedManifest?.skill_slug).toBe('demo-skill');
    db.close();
  });

  it('stores and reads files in FsContentStore and creates valid gzip tarballs', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillhub-vault-'));
    try {
      const store = new FsContentStore(tmpDir);
      const md = enc.encode('# Vault Skill');
      const sha = await sha256Hex(md);
      const prefix = makeStoragePrefix('vault-skill', '2.0.0');
      const manifest: VersionManifest = {
        schema_version: '1.0',
        skill_slug: 'vault-skill',
        version: '2.0.0',
        integrity_sha256: sha,
        generated_at: new Date().toISOString(),
        frontmatter: { name: 'vault-skill', description: 'Vault test' },
        provenance: {
          github_owner: 'org',
          github_repo: 'repo',
          github_url: 'https://github.com/org/repo',
          github_subpath: '',
          upstream_ref: 'main',
          upstream_commit_sha: 'abcdef123456',
          license_spdx: 'Apache-2.0',
        },
        files: [],
      };

      await store.putVersion(prefix, manifest, [
        {
          relPath: 'SKILL.md',
          content: md,
          mimeType: 'text/markdown; charset=utf-8',
          sha256: sha,
          sizeBytes: md.byteLength,
        },
      ]);

      const readBack = await store.getFile(prefix, 'SKILL.md');
      expect(readBack?.sha256).toBe(sha);

      const gz = await createTarGz([{ name: 'vault-skill-2.0.0/SKILL.md', content: md }]);
      // Gzip magic bytes: 0x1f 0x8b
      expect(gz[0]).toBe(0x1f);
      expect(gz[1]).toBe(0x8b);
      expect(gz.byteLength).toBeGreaterThan(20);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
