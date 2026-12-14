import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRuntimeConfig } from '../config/runtime.js';
import type { DbAdapter } from '../db/adapter.js';
import { NodeSqliteAdapter } from '../db/node-sqlite-adapter.js';
import type { SkillFileMeta, UserRole, VersionManifest } from '../domain/types.js';
import { recordAudit } from '../services/audit.service.js';
import { DEFAULT_CATEGORIES } from '../services/auth.service.js';
import {
  classifyFileKind,
  extractSkillExcerpt,
  normalizeTags,
  parseSkillMd,
} from '../services/parser.service.js';
import { scanSkillPackage } from '../services/scanner.service.js';
import { refreshSkillFtsIndex } from '../services/skill.service.js';
import {
  computeIntegrityHash,
  detectMimeType,
  isTextMime,
  makeStoragePrefix,
  type ContentStore,
  type SkillFilePayload,
} from '../storage/content-store.js';
import { FsContentStore } from '../storage/fs-store.js';
import { SqliteContentStore } from '../storage/sqlite-store.js';
import { generateId, hashPassword, sha256Hex } from '../utils/crypto.js';
import { SEED_SKILLS } from './seed-data.js';

const encoder = new TextEncoder();

export async function runSeed(db: DbAdapter, contentStore: ContentStore): Promise<void> {
  const now = new Date().toISOString();

  // 1. Seed categories idempotently
  const catMap = new Map<string, string>();
  for (const c of DEFAULT_CATEGORIES) {
    const existing = await db.queryOne<{ id: string }>('SELECT id FROM categories WHERE slug = ?', [
      c.slug,
    ]);
    if (existing) {
      catMap.set(c.slug, existing.id);
    } else {
      const id = generateId('cat');
      await db.execute(
        `INSERT INTO categories (id, slug, name, description, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, c.slug, c.name, c.description, c.sort_order, now],
      );
      catMap.set(c.slug, id);
    }
  }

  // 2. Seed demo users for all 4 RBAC roles idempotently
  const demoUsers: Array<{
    username: string;
    email: string;
    password: string;
    displayName: string;
    role: UserRole;
  }> = [
    {
      username: 'admin',
      email: 'admin@skillhub.local',
      password: process.env.BOOTSTRAP_ADMIN_PASSWORD || 'Admin@SkillHub2026!',
      displayName: 'Platform Administrator',
      role: 'admin',
    },
    {
      username: 'reviewer',
      email: 'reviewer@skillhub.local',
      password: 'Reviewer@SkillHub2026!',
      displayName: 'Security Reviewer',
      role: 'reviewer',
    },
    {
      username: 'contributor',
      email: 'contributor@skillhub.local',
      password: 'Contrib@SkillHub2026!',
      displayName: 'Skill Contributor',
      role: 'contributor',
    },
    {
      username: 'consumer',
      email: 'consumer@skillhub.local',
      password: 'Consumer@SkillHub2026!',
      displayName: 'Agent Developer',
      role: 'consumer',
    },
  ];

  const userIds = new Map<string, string>();
  for (const u of demoUsers) {
    const existing = await db.queryOne<{ id: string }>('SELECT id FROM users WHERE username = ?', [
      u.username,
    ]);
    if (existing) {
      userIds.set(u.username, existing.id);
    } else {
      const id = generateId('usr');
      const pwHash = await hashPassword(u.password);
      await db.execute(
        `INSERT INTO users
          (id, username, email, password_hash, display_name, role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [id, u.username, u.email, pwHash, u.displayName, u.role, now, now],
      );
      userIds.set(u.username, id);
    }
  }

  const contributorId = userIds.get('contributor')!;
  const reviewerId = userIds.get('reviewer')!;

  // 3. Seed curated & pending skills idempotently
  for (const spec of SEED_SKILLS) {
    const existing = await db.queryOne<{ id: string }>('SELECT id FROM skills WHERE slug = ?', [
      spec.slug,
    ]);
    if (existing) {
      continue;
    }

    const rawSkillMd = spec.files['SKILL.md']!;
    const parsedMd = parseSkillMd(rawSkillMd);

    const filePayloads: SkillFilePayload[] = [];
    const fileMetas: SkillFileMeta[] = [];
    let totalBytes = 0;

    for (const [relPath, text] of Object.entries(spec.files)) {
      const content = encoder.encode(text);
      const mimeType = detectMimeType(relPath);
      const digest = await sha256Hex(content);
      totalBytes += content.byteLength;
      filePayloads.push({
        relPath,
        content,
        mimeType,
        sha256: digest,
        sizeBytes: content.byteLength,
      });
      fileMetas.push({
        rel_path: relPath,
        file_kind: classifyFileKind(relPath),
        mime_type: mimeType,
        size_bytes: content.byteLength,
        sha256: digest,
      });
    }

    const scanResult = scanSkillPackage({
      files: filePayloads.map((f) => ({
        relPath: f.relPath,
        content: f.content,
        isText: isTextMime(f.mimeType),
      })),
      parsedSkillMd: parsedMd,
      repoLicenseSpdx: spec.licenseSpdx,
    });

    const integritySha = await computeIntegrityHash(fileMetas);
    const storagePrefix = makeStoragePrefix(spec.slug, spec.version);
    const githubUrl = `https://github.com/${spec.githubOwner}/${spec.githubRepo}`;
    const commitUrl = `${githubUrl}/commit/${spec.commitSha}`;

    const manifest: VersionManifest = {
      schema_version: '1.0',
      skill_slug: spec.slug,
      version: spec.version,
      integrity_sha256: integritySha,
      generated_at: now,
      frontmatter: parsedMd.frontmatter,
      provenance: {
        github_owner: spec.githubOwner,
        github_repo: spec.githubRepo,
        github_url: githubUrl,
        github_subpath: spec.githubSubpath,
        upstream_ref: 'main',
        upstream_commit_sha: spec.commitSha,
        license_spdx: scanResult.license_detected,
      },
      files: fileMetas,
    };

    await contentStore.putVersion(storagePrefix, manifest, filePayloads);

    const skillId = generateId('skl');
    const versionId = generateId('ver');
    const scanId = generateId('scn');
    const versionStatus = spec.publish ? 'published' : 'pending_review';
    const mirrorStatus = spec.publish ? 'local_archived' : 'not_configured';

    await db.execute(
      `INSERT INTO skills
        (id, slug, name, summary, category_id, source_type, github_owner, github_repo, github_url,
         github_subpath, github_default_branch, license_spdx, license_url, is_curated, status,
         latest_published_version_id, owner_user_id, api_fetch_count, bundle_download_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'github_external', ?, ?, ?, ?, 'main', ?, NULL, ?, 'active', ?, ?, ?, ?, ?, ?)`,
      [
        skillId,
        spec.slug,
        spec.name,
        parsedMd.frontmatter.description,
        catMap.get(spec.categorySlug) ?? null,
        spec.githubOwner,
        spec.githubRepo,
        githubUrl,
        spec.githubSubpath,
        scanResult.license_detected,
        spec.curated ? 1 : 0,
        spec.publish ? versionId : null,
        contributorId,
        spec.apiFetches,
        spec.bundleDownloads,
        now,
        now,
      ],
    );

    for (const tag of normalizeTags(spec.tags)) {
      await db.execute('INSERT OR IGNORE INTO skill_tags (skill_id, tag) VALUES (?, ?)', [
        skillId,
        tag,
      ]);
    }

    await db.execute(
      `INSERT INTO skill_versions
        (id, skill_id, version, status, upstream_ref, upstream_commit_sha, upstream_commit_url,
         mirror_status, mirror_repo, mirror_commit_sha, mirror_tag, mirror_url, mirror_error,
         storage_driver, storage_prefix, integrity_sha256, file_count, total_bytes,
         frontmatter_json, skill_md_excerpt, security_score, risk_level, license_spdx,
         license_compatibility, submitted_by, published_at, status_reason, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'main', ?, ?, ?, NULL, NULL, NULL, NULL, NULL,
               ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        versionId,
        skillId,
        spec.version,
        versionStatus,
        spec.commitSha,
        commitUrl,
        mirrorStatus,
        contentStore.driverName,
        storagePrefix,
        integritySha,
        fileMetas.length,
        totalBytes,
        JSON.stringify(parsedMd.frontmatter),
        extractSkillExcerpt(parsedMd.body, 280),
        scanResult.score,
        scanResult.risk_level,
        scanResult.license_detected,
        scanResult.license_compatibility,
        contributorId,
        spec.publish ? now : null,
        now,
        now,
      ],
    );

    for (const meta of fileMetas) {
      await db.execute(
        `INSERT INTO skill_version_files
          (id, version_id, rel_path, file_kind, mime_type, size_bytes, sha256)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          generateId('fil'),
          versionId,
          meta.rel_path,
          meta.file_kind,
          meta.mime_type,
          meta.size_bytes,
          meta.sha256,
        ],
      );
    }

    await db.execute(
      `INSERT INTO security_scans
        (id, version_id, scanner_version, score, risk_level, license_detected,
         license_compatibility, summary_json, findings_json, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        scanId,
        versionId,
        scanResult.scanner_version,
        scanResult.score,
        scanResult.risk_level,
        scanResult.license_detected,
        scanResult.license_compatibility,
        JSON.stringify(scanResult.summary),
        JSON.stringify(scanResult.findings),
        now,
      ],
    );

    if (spec.publish) {
      await db.execute(
        `INSERT INTO review_records (id, version_id, reviewer_id, decision, comment, curated_grant, created_at)
         VALUES (?, ?, ?, 'approve', ?, ?, ?)`,
        [
          generateId('rev'),
          versionId,
          reviewerId,
          'Passed automated security & license scan and manual review.',
          spec.curated ? 1 : 0,
          now,
        ],
      );
      await refreshSkillFtsIndex(db, contentStore, skillId);
    }

    await recordAudit(db, {
      actorUserId: contributorId,
      action: 'seed.skill.imported',
      targetType: 'skill_version',
      targetId: versionId,
      metadata: { slug: spec.slug, version: spec.version, status: versionStatus },
    });
  }
}

// Direct CLI execution
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const backendRoot = path.resolve(__dirname, '../..');
  for (const candidate of [path.join(backendRoot, '.env'), path.resolve(backendRoot, '..', '.env')]) {
    if (fs.existsSync(candidate) && typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(candidate);
        break;
      } catch {
        // Ignore optional .env errors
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
  const store =
    config.storageDriver === 'sqlite' ? new SqliteContentStore(db) : new FsContentStore(vaultRoot);

  await runSeed(db, store);
  db.close();
  console.log(
    `[SkillHub Seed] Seeded demo users, categories, and ${SEED_SKILLS.length} skills into ${dbPath} (storage=${store.driverName}).`,
  );
}
