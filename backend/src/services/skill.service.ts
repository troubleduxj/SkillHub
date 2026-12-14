import type { RuntimeConfig } from '../config/runtime.js';
import type { DbAdapter, DbStatement, SqlParam } from '../db/adapter.js';
import type {
  AuthActor,
  LicenseCompatibility,
  MirrorStatus,
  RiskLevel,
  SecurityScanResult,
  SkillFileMeta,
  SkillFrontmatter,
  SkillSourceType,
  SkillVersionStatus,
  VersionManifest,
} from '../domain/types.js';
import {
  computeIntegrityHash,
  isTextMime,
  makeStoragePrefix,
  normalizeRelPath,
  type ContentStore,
  type SkillFilePayload,
} from '../storage/content-store.js';
import { createTarGz } from '../storage/targz.js';
import { generateId, sha256Hex } from '../utils/crypto.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { recordAudit } from './audit.service.js';
import { fetchGitHubSkillSnapshot, parseGitHubUrl } from './github.service.js';
import {
  classifyFileKind,
  extractSkillExcerpt,
  normalizeTags,
  parseSkillMd,
  slugify,
} from './parser.service.js';
import { scanSkillPackage } from './scanner.service.js';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export interface ServiceContext {
  db: DbAdapter;
  contentStore: ContentStore;
  config: RuntimeConfig;
  fetchImpl?: typeof fetch;
}

export function buildSafeFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .trim()
    .split(/[\s\-_/.,;:!?()[\]{}"'`]+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length >= 1)
    .slice(0, 8);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

export async function refreshSkillFtsIndex(
  db: DbAdapter,
  contentStore: ContentStore,
  skillId: string,
): Promise<void> {
  await db.execute('DELETE FROM skills_fts WHERE skill_id = ?', [skillId]);

  const skill = await db.queryOne<{
    id: string;
    slug: string;
    name: string;
    summary: string;
    status: string;
    latest_published_version_id: string | null;
  }>(
    `SELECT id, slug, name, summary, status, latest_published_version_id
     FROM skills WHERE id = ?`,
    [skillId],
  );

  if (!skill || skill.status !== 'active' || !skill.latest_published_version_id) {
    return;
  }

  const version = await db.queryOne<{ storage_prefix: string; skill_md_excerpt: string }>(
    `SELECT storage_prefix, skill_md_excerpt FROM skill_versions WHERE id = ? AND status IN ('published', 'deprecated')`,
    [skill.latest_published_version_id],
  );
  if (!version) return;

  const tagRows = await db.query<{ tag: string }>(
    'SELECT tag FROM skill_tags WHERE skill_id = ?',
    [skillId],
  );
  const tagsText = tagRows.map((r) => r.tag).join(' ');

  let skillMdText = version.skill_md_excerpt;
  try {
    const file = await contentStore.getFile(version.storage_prefix, 'SKILL.md');
    if (file) {
      skillMdText = decoder.decode(file.content).slice(0, 16_000);
    }
  } catch {
    // Fallback to excerpt
  }

  await db.execute(
    `INSERT INTO skills_fts (skill_id, slug, name, summary, tags_text, skill_md_text)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [skill.id, skill.slug, skill.name, skill.summary, tagsText, skillMdText],
  );
}

export async function submitSkillFromGitHub(
  ctx: ServiceContext,
  actor: AuthActor,
  input: {
    github_url: string;
    subpath?: string;
    ref?: string;
    version?: string;
    category_slug?: string;
    tags?: string[];
    source_type?: SkillSourceType;
  },
  ipAddress?: string | null,
) {
  const parsedUrl = parseGitHubUrl(input.github_url, input.subpath, input.ref);
  const snapshot = await fetchGitHubSkillSnapshot(parsedUrl, {
    githubToken: ctx.config.githubToken || undefined,
    fetchImpl: ctx.fetchImpl,
  });

  // Locate SKILL.md (case-sensitive preferred, case-insensitive fallback)
  const skillMdFile =
    snapshot.files.find((f) => f.relPath === 'SKILL.md') ??
    snapshot.files.find((f) => f.relPath.toLowerCase() === 'skill.md');

  if (!skillMdFile) {
    throw badRequest(
      'Repository directory does not contain a root SKILL.md file. Provide the subpath containing SKILL.md.',
    );
  }

  // Canonicalize SKILL.md casing
  if (skillMdFile.relPath !== 'SKILL.md') {
    skillMdFile.relPath = 'SKILL.md';
  }

  const rawSkillMd = decoder.decode(skillMdFile.content);
  const parsedMd = parseSkillMd(rawSkillMd);

  const scanResult = scanSkillPackage({
    files: snapshot.files.map((f) => ({
      relPath: f.relPath,
      content: f.content,
      isText: isTextMime(f.mimeType),
    })),
    parsedSkillMd: parsedMd,
    repoLicenseSpdx: snapshot.repoLicenseSpdx,
    licenseFileText: snapshot.licenseFileText,
    skippedSpecialEntries: snapshot.skippedSpecialEntries,
  });

  const derivedName =
    parsedMd.frontmatter.name ||
    snapshot.subpath.split('/').filter(Boolean).pop() ||
    snapshot.repo;
  const slug = slugify(derivedName);
  const summary =
    parsedMd.frontmatter.description || extractSkillExcerpt(parsedMd.body, 200) || derivedName;

  // Resolve category if provided
  let categoryId: string | null = null;
  if (input.category_slug) {
    const cat = await ctx.db.queryOne<{ id: string }>(
      'SELECT id FROM categories WHERE slug = ?',
      [input.category_slug.trim().toLowerCase()],
    );
    if (!cat) {
      throw badRequest(`Unknown category slug: ${input.category_slug}`);
    }
    categoryId = cat.id;
  } else {
    const firstCat = await ctx.db.queryOne<{ id: string }>(
      'SELECT id FROM categories ORDER BY sort_order ASC LIMIT 1',
    );
    categoryId = firstCat?.id ?? null;
  }

  // Check whether skill already exists (by slug or exact GitHub repo + subpath)
  const existingSkill = await ctx.db.queryOne<{
    id: string;
    slug: string;
    owner_user_id: string;
    github_owner: string;
    github_repo: string;
    github_subpath: string;
  }>(
    `SELECT id, slug, owner_user_id, github_owner, github_repo, github_subpath
     FROM skills
     WHERE slug = ? OR (github_owner = ? AND github_repo = ? AND github_subpath = ?)`,
    [slug, snapshot.owner, snapshot.repo, snapshot.subpath],
  );

  // Determine version identifier
  let versionLabel = (input.version || parsedMd.frontmatter.version || '').trim();
  if (!versionLabel) {
    versionLabel = `0.1.0-${snapshot.commitSha.slice(0, 7)}`;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,48}$/.test(versionLabel)) {
    throw badRequest(`Invalid version identifier: ${versionLabel}`);
  }

  if (existingSkill) {
    const dupVersion = await ctx.db.queryOne<{ id: string }>(
      'SELECT id FROM skill_versions WHERE skill_id = ? AND version = ?',
      [existingSkill.id, versionLabel],
    );
    if (dupVersion) {
      throw conflict(
        `Version "${versionLabel}" already exists for skill "${existingSkill.slug}". Bump version in SKILL.md or pass an explicit version parameter.`,
      );
    }
  }

  // Prepare immutable file payloads & integrity SHA-256
  const filePayloads: SkillFilePayload[] = [];
  const fileMetas: SkillFileMeta[] = [];
  let totalBytes = 0;

  for (const f of snapshot.files) {
    const safeRel = normalizeRelPath(f.relPath);
    const digest = await sha256Hex(f.content);
    totalBytes += f.content.byteLength;
    filePayloads.push({
      relPath: safeRel,
      content: f.content,
      mimeType: f.mimeType,
      sha256: digest,
      sizeBytes: f.content.byteLength,
    });
    fileMetas.push({
      rel_path: safeRel,
      file_kind: classifyFileKind(safeRel),
      mime_type: f.mimeType,
      size_bytes: f.content.byteLength,
      sha256: digest,
    });
  }

  const effectiveSlug = existingSkill?.slug ?? slug;
  const integritySha = await computeIntegrityHash(fileMetas);
  const storagePrefix = makeStoragePrefix(effectiveSlug, versionLabel);
  const now = new Date().toISOString();

  const manifest: VersionManifest = {
    schema_version: '1.0',
    skill_slug: effectiveSlug,
    version: versionLabel,
    integrity_sha256: integritySha,
    generated_at: now,
    frontmatter: parsedMd.frontmatter,
    provenance: {
      github_owner: snapshot.owner,
      github_repo: snapshot.repo,
      github_url: snapshot.repoUrl,
      github_subpath: snapshot.subpath,
      upstream_ref: snapshot.ref,
      upstream_commit_sha: snapshot.commitSha,
      license_spdx: scanResult.license_detected,
    },
    files: fileMetas,
  };

  // Persist immutable version payload in ContentStore (D1 blobs / FS Vault / R2)
  await ctx.contentStore.putVersion(storagePrefix, manifest, filePayloads);

  const skillId = existingSkill?.id ?? generateId('skl');
  const versionId = generateId('ver');
  const scanId = generateId('scn');
  const mergedTags = normalizeTags([...(parsedMd.frontmatter.tags ?? []), ...(input.tags ?? [])]);
  const excerpt = extractSkillExcerpt(parsedMd.body, 280);

  const statements: DbStatement[] = [];

  if (!existingSkill) {
    statements.push({
      sql: `INSERT INTO skills
        (id, slug, name, summary, category_id, source_type, github_owner, github_repo, github_url,
         github_subpath, github_default_branch, license_spdx, license_url, is_curated, status,
         latest_published_version_id, owner_user_id, api_fetch_count, bundle_download_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', NULL, ?, 0, 0, ?, ?)`,
      params: [
        skillId,
        effectiveSlug,
        derivedName,
        summary,
        categoryId,
        input.source_type ?? 'github_external',
        snapshot.owner,
        snapshot.repo,
        snapshot.repoUrl,
        snapshot.subpath,
        snapshot.defaultBranch,
        scanResult.license_detected,
        snapshot.repoLicenseUrl,
        actor.userId,
        now,
        now,
      ],
    });
  } else {
    statements.push({
      sql: `UPDATE skills SET updated_at = ? WHERE id = ?`,
      params: [now, skillId],
    });
  }

  for (const tag of mergedTags) {
    statements.push({
      sql: `INSERT OR IGNORE INTO skill_tags (skill_id, tag) VALUES (?, ?)`,
      params: [skillId, tag],
    });
  }

  statements.push({
    sql: `INSERT INTO skill_versions
      (id, skill_id, version, status, upstream_ref, upstream_commit_sha, upstream_commit_url,
       mirror_status, mirror_repo, mirror_commit_sha, mirror_tag, mirror_url, mirror_error,
       storage_driver, storage_prefix, integrity_sha256, file_count, total_bytes,
       frontmatter_json, skill_md_excerpt, security_score, risk_level, license_spdx,
       license_compatibility, submitted_by, published_at, status_reason, created_at, updated_at)
     VALUES (?, ?, ?, 'pending_review', ?, ?, ?, 'not_configured', NULL, NULL, NULL, NULL, NULL,
             ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
    params: [
      versionId,
      skillId,
      versionLabel,
      snapshot.ref,
      snapshot.commitSha,
      snapshot.commitUrl,
      ctx.contentStore.driverName,
      storagePrefix,
      integritySha,
      fileMetas.length,
      totalBytes,
      JSON.stringify(parsedMd.frontmatter),
      excerpt,
      scanResult.score,
      scanResult.risk_level,
      scanResult.license_detected,
      scanResult.license_compatibility,
      actor.userId,
      now,
      now,
    ],
  });

  for (const meta of fileMetas) {
    statements.push({
      sql: `INSERT INTO skill_version_files
        (id, version_id, rel_path, file_kind, mime_type, size_bytes, sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        generateId('fil'),
        versionId,
        meta.rel_path,
        meta.file_kind,
        meta.mime_type,
        meta.size_bytes,
        meta.sha256,
      ],
    });
  }

  statements.push({
    sql: `INSERT INTO security_scans
      (id, version_id, scanner_version, score, risk_level, license_detected,
       license_compatibility, summary_json, findings_json, scanned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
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
  });

  await ctx.db.batch(statements);

  await recordAudit(ctx.db, {
    actorUserId: actor.userId,
    actorApiKeyId: actor.apiKeyId ?? null,
    action: 'skill.version.submitted',
    targetType: 'skill_version',
    targetId: versionId,
    metadata: {
      skill_slug: effectiveSlug,
      version: versionLabel,
      upstream_repo: `${snapshot.owner}/${snapshot.repo}`,
      upstream_commit_sha: snapshot.commitSha,
      security_score: scanResult.score,
      risk_level: scanResult.risk_level,
    },
    ipAddress,
  });

  return {
    skill_id: skillId,
    slug: effectiveSlug,
    name: derivedName,
    version_id: versionId,
    version: versionLabel,
    status: 'pending_review' as SkillVersionStatus,
    upstream_commit_sha: snapshot.commitSha,
    integrity_sha256: integritySha,
    file_count: fileMetas.length,
    total_bytes: totalBytes,
    security_scan: scanResult,
  };
}

export async function syncSkillFromUpstream(
  ctx: ServiceContext,
  actor: AuthActor,
  slug: string,
  options: { ref?: string; version?: string } = {},
  ipAddress?: string | null,
) {
  const skill = await ctx.db.queryOne<{
    id: string;
    slug: string;
    github_url: string;
    github_subpath: string;
    github_default_branch: string;
    category_id: string | null;
  }>(
    `SELECT id, slug, github_url, github_subpath, github_default_branch, category_id
     FROM skills WHERE slug = ?`,
    [slug],
  );
  if (!skill) {
    throw notFound(`Skill "${slug}" not found`);
  }

  const ref = options.ref || skill.github_default_branch || 'main';
  const parsed = parseGitHubUrl(skill.github_url, skill.github_subpath, ref);
  const snapshot = await fetchGitHubSkillSnapshot(parsed, {
    githubToken: ctx.config.githubToken || undefined,
    fetchImpl: ctx.fetchImpl,
  });

  const existingCommit = await ctx.db.queryOne<{ id: string; version: string; status: string }>(
    `SELECT id, version, status FROM skill_versions
     WHERE skill_id = ? AND upstream_commit_sha = ?`,
    [skill.id, snapshot.commitSha],
  );
  if (existingCommit) {
    return {
      up_to_date: true,
      message: `Upstream commit ${snapshot.commitSha.slice(0, 7)} is already tracked as version ${existingCommit.version} (${existingCommit.status}).`,
      existing_version: existingCommit,
    };
  }

  const cat = skill.category_id
    ? await ctx.db.queryOne<{ slug: string }>('SELECT slug FROM categories WHERE id = ?', [
        skill.category_id,
      ])
    : null;

  const submitted = await submitSkillFromGitHub(
    ctx,
    actor,
    {
      github_url: skill.github_url,
      subpath: skill.github_subpath || undefined,
      ref,
      version: options.version,
      category_slug: cat?.slug,
    },
    ipAddress,
  );

  return {
    up_to_date: false,
    message: `Imported new candidate version ${submitted.version} for review (live published version unchanged).`,
    submission: submitted,
  };
}

interface CatalogRow {
  id: string;
  slug: string;
  name: string;
  summary: string;
  category_slug: string | null;
  category_name: string | null;
  source_type: SkillSourceType;
  github_owner: string;
  github_repo: string;
  github_url: string;
  github_subpath: string;
  license_spdx: string;
  is_curated: number;
  api_fetch_count: number;
  bundle_download_count: number;
  updated_at: string;
  latest_version: string;
  security_score: number;
  risk_level: RiskLevel;
  mirror_status: MirrorStatus;
  published_at: string | null;
}

export async function searchCatalog(
  db: DbAdapter,
  filters: {
    q?: string;
    category?: string;
    tag?: string;
    license?: string;
    max_risk?: RiskLevel;
    curated_only?: boolean;
    sort?: 'relevance' | 'popular' | 'updated' | 'newest';
    page: number;
    limit: number;
  },
) {
  const where: string[] = [`s.status = 'active'`, `v.status IN ('published', 'deprecated')`];
  const params: SqlParam[] = [];
  let ftsJoin = '';

  const ftsQuery = filters.q ? buildSafeFtsQuery(filters.q) : null;
  if (ftsQuery) {
    ftsJoin = 'JOIN skills_fts fts ON fts.skill_id = s.id';
    where.push('skills_fts MATCH ?');
    params.push(ftsQuery);
  }

  if (filters.category) {
    where.push('c.slug = ?');
    params.push(filters.category.toLowerCase());
  }

  if (filters.tag) {
    where.push(
      'EXISTS (SELECT 1 FROM skill_tags st WHERE st.skill_id = s.id AND st.tag = ?)',
    );
    params.push(filters.tag.toLowerCase());
  }

  if (filters.license) {
    where.push('LOWER(s.license_spdx) = LOWER(?)');
    params.push(filters.license);
  }

  if (filters.max_risk) {
    const allowedRisks: Record<RiskLevel, string[]> = {
      low: ['low'],
      medium: ['low', 'medium'],
      high: ['low', 'medium', 'high'],
      critical: ['low', 'medium', 'high', 'critical'],
    };
    const list = allowedRisks[filters.max_risk];
    where.push(`v.risk_level IN (${list.map(() => '?').join(', ')})`);
    params.push(...list);
  }

  if (filters.curated_only) {
    where.push('s.is_curated = 1');
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const sortMode = filters.sort ?? (ftsQuery ? 'relevance' : 'popular');

  let orderSql = 's.is_curated DESC, s.api_fetch_count DESC, v.published_at DESC';
  if (sortMode === 'relevance' && ftsQuery) {
    orderSql = 'bm25(skills_fts) ASC, s.is_curated DESC, s.api_fetch_count DESC';
  } else if (sortMode === 'updated') {
    orderSql = 'v.published_at DESC, s.updated_at DESC';
  } else if (sortMode === 'newest') {
    orderSql = 's.created_at DESC';
  }

  const offset = (filters.page - 1) * filters.limit;

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total
     FROM skills s
     JOIN skill_versions v ON v.id = s.latest_published_version_id
     LEFT JOIN categories c ON c.id = s.category_id
     ${ftsJoin}
     ${whereSql}`,
    params,
  );

  const rows = await db.query<CatalogRow>(
    `SELECT s.id, s.slug, s.name, s.summary,
            c.slug AS category_slug, c.name AS category_name,
            s.source_type, s.github_owner, s.github_repo, s.github_url, s.github_subpath,
            s.license_spdx, s.is_curated, s.api_fetch_count, s.bundle_download_count, s.updated_at,
            v.version AS latest_version, v.security_score, v.risk_level, v.mirror_status, v.published_at
     FROM skills s
     JOIN skill_versions v ON v.id = s.latest_published_version_id
     LEFT JOIN categories c ON c.id = s.category_id
     ${ftsJoin}
     ${whereSql}
     ORDER BY ${orderSql}
     LIMIT ? OFFSET ?`,
    [...params, filters.limit, offset],
  );

  // Batch load tags for returned page
  const skillIds = rows.map((r) => r.id);
  const tagsMap = new Map<string, string[]>();
  if (skillIds.length > 0) {
    const tagRows = await db.query<{ skill_id: string; tag: string }>(
      `SELECT skill_id, tag FROM skill_tags WHERE skill_id IN (${skillIds.map(() => '?').join(', ')})`,
      skillIds,
    );
    for (const tr of tagRows) {
      const list = tagsMap.get(tr.skill_id) ?? [];
      list.push(tr.tag);
      tagsMap.set(tr.skill_id, list);
    }
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      summary: r.summary,
      category: r.category_slug ? { slug: r.category_slug, name: r.category_name } : null,
      tags: tagsMap.get(r.id) ?? [],
      latest_version: r.latest_version,
      license_spdx: r.license_spdx,
      is_curated: r.is_curated === 1,
      security_score: r.security_score,
      risk_level: r.risk_level,
      mirror_status: r.mirror_status,
      source: {
        type: r.source_type,
        github_owner: r.github_owner,
        github_repo: r.github_repo,
        github_url: r.github_url,
        github_subpath: r.github_subpath,
      },
      stats: {
        api_fetch_count: r.api_fetch_count,
        bundle_download_count: r.bundle_download_count,
      },
      published_at: r.published_at,
      updated_at: r.updated_at,
    })),
    total: Number(countRow?.total ?? 0),
    page: filters.page,
    limit: filters.limit,
  };
}

export async function getSkillDetail(db: DbAdapter, slug: string, includeUnpublished = false) {
  const skill = await db.queryOne<{
    id: string;
    slug: string;
    name: string;
    summary: string;
    category_slug: string | null;
    category_name: string | null;
    source_type: SkillSourceType;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    github_default_branch: string;
    license_spdx: string;
    license_url: string | null;
    is_curated: number;
    status: string;
    latest_published_version_id: string | null;
    owner_username: string;
    api_fetch_count: number;
    bundle_download_count: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT s.*, c.slug AS category_slug, c.name AS category_name, u.username AS owner_username
     FROM skills s
     LEFT JOIN categories c ON c.id = s.category_id
     JOIN users u ON u.id = s.owner_user_id
     WHERE s.slug = ?`,
    [slug],
  );
  if (!skill) {
    throw notFound(`Skill "${slug}" not found`);
  }

  const versionClause = includeUnpublished
    ? ''
    : `AND status IN ('published', 'deprecated')`;

  const versions = await db.query<{
    id: string;
    version: string;
    status: SkillVersionStatus;
    upstream_ref: string;
    upstream_commit_sha: string;
    upstream_commit_url: string;
    mirror_status: MirrorStatus;
    mirror_repo: string | null;
    mirror_commit_sha: string | null;
    mirror_tag: string | null;
    mirror_url: string | null;
    integrity_sha256: string;
    file_count: number;
    total_bytes: number;
    security_score: number;
    risk_level: RiskLevel;
    license_spdx: string;
    license_compatibility: LicenseCompatibility;
    published_at: string | null;
    status_reason: string | null;
    created_at: string;
  }>(
    `SELECT id, version, status, upstream_ref, upstream_commit_sha, upstream_commit_url,
            mirror_status, mirror_repo, mirror_commit_sha, mirror_tag, mirror_url,
            integrity_sha256, file_count, total_bytes, security_score, risk_level,
            license_spdx, license_compatibility, published_at, status_reason, created_at
     FROM skill_versions
     WHERE skill_id = ? ${versionClause}
     ORDER BY created_at DESC`,
    [skill.id],
  );

  if (!includeUnpublished && versions.length === 0) {
    throw notFound(`Skill "${slug}" has no published versions`);
  }

  const tags = (
    await db.query<{ tag: string }>('SELECT tag FROM skill_tags WHERE skill_id = ?', [skill.id])
  ).map((r) => r.tag);

  const latestVersion =
    versions.find((v) => v.id === skill.latest_published_version_id) ?? versions[0] ?? null;

  return {
    id: skill.id,
    slug: skill.slug,
    name: skill.name,
    summary: skill.summary,
    category: skill.category_slug ? { slug: skill.category_slug, name: skill.category_name } : null,
    tags,
    is_curated: skill.is_curated === 1,
    status: skill.status,
    owner_username: skill.owner_username,
    license_spdx: skill.license_spdx,
    license_url: skill.license_url,
    source: {
      type: skill.source_type,
      github_owner: skill.github_owner,
      github_repo: skill.github_repo,
      github_url: skill.github_url,
      github_subpath: skill.github_subpath,
      github_default_branch: skill.github_default_branch,
    },
    stats: {
      api_fetch_count: skill.api_fetch_count,
      bundle_download_count: skill.bundle_download_count,
    },
    latest_version: latestVersion,
    versions,
    created_at: skill.created_at,
    updated_at: skill.updated_at,
  };
}

interface ResolvedVersionRow {
  id: string;
  skill_id: string;
  slug: string;
  skill_name: string;
  version: string;
  status: SkillVersionStatus;
  upstream_ref: string;
  upstream_commit_sha: string;
  upstream_commit_url: string;
  mirror_status: MirrorStatus;
  mirror_repo: string | null;
  mirror_commit_sha: string | null;
  mirror_tag: string | null;
  mirror_url: string | null;
  storage_prefix: string;
  integrity_sha256: string;
  file_count: number;
  total_bytes: number;
  frontmatter_json: string;
  security_score: number;
  risk_level: RiskLevel;
  license_spdx: string;
  license_compatibility: LicenseCompatibility;
  published_at: string | null;
  status_reason: string | null;
  github_owner: string;
  github_repo: string;
  github_url: string;
  github_subpath: string;
  source_type: SkillSourceType;
  is_curated: number;
}

export async function resolveSkillVersion(
  db: DbAdapter,
  slug: string,
  versionOrLatest: string,
  allowUnpublished = false,
): Promise<ResolvedVersionRow> {
  let row: ResolvedVersionRow | null = null;

  if (versionOrLatest === 'latest') {
    row = await db.queryOne<ResolvedVersionRow>(
      `SELECT v.*, s.slug, s.name AS skill_name, s.github_owner, s.github_repo,
              s.github_url, s.github_subpath, s.source_type, s.is_curated
       FROM skills s
       JOIN skill_versions v ON v.id = s.latest_published_version_id
       WHERE s.slug = ? AND v.status IN ('published', 'deprecated')`,
      [slug],
    );
  } else {
    const statusFilter = allowUnpublished ? '' : `AND v.status IN ('published', 'deprecated')`;
    row = await db.queryOne<ResolvedVersionRow>(
      `SELECT v.*, s.slug, s.name AS skill_name, s.github_owner, s.github_repo,
              s.github_url, s.github_subpath, s.source_type, s.is_curated
       FROM skill_versions v
       JOIN skills s ON s.id = v.skill_id
       WHERE s.slug = ? AND v.version = ? ${statusFilter}`,
      [slug, versionOrLatest],
    );
  }

  if (!row) {
    throw notFound(`Version "${versionOrLatest}" for skill "${slug}" not found or unavailable`);
  }
  return row;
}

export async function getVersionDetails(
  db: DbAdapter,
  slug: string,
  versionOrLatest: string,
  allowUnpublished = false,
) {
  const row = await resolveSkillVersion(db, slug, versionOrLatest, allowUnpublished);
  const files = await db.query<SkillFileMeta>(
    `SELECT rel_path, file_kind, mime_type, size_bytes, sha256
     FROM skill_version_files
     WHERE version_id = ?
     ORDER BY CASE WHEN rel_path = 'SKILL.md' THEN 0 ELSE 1 END, rel_path ASC`,
    [row.id],
  );
  const scanRow = await db.queryOne<{
    scanner_version: string;
    score: number;
    risk_level: RiskLevel;
    license_detected: string;
    license_compatibility: LicenseCompatibility;
    summary_json: string;
    findings_json: string;
    scanned_at: string;
  }>(
    `SELECT scanner_version, score, risk_level, license_detected, license_compatibility,
            summary_json, findings_json, scanned_at
     FROM security_scans
     WHERE version_id = ?
     ORDER BY scanned_at DESC LIMIT 1`,
    [row.id],
  );

  return {
    id: row.id,
    skill_slug: row.slug,
    skill_name: row.skill_name,
    version: row.version,
    status: row.status,
    status_reason: row.status_reason,
    is_curated: row.is_curated === 1,
    integrity_sha256: row.integrity_sha256,
    file_count: row.file_count,
    total_bytes: row.total_bytes,
    frontmatter: JSON.parse(row.frontmatter_json) as SkillFrontmatter,
    provenance: {
      source_type: row.source_type,
      github_owner: row.github_owner,
      github_repo: row.github_repo,
      github_url: row.github_url,
      github_subpath: row.github_subpath,
      upstream_ref: row.upstream_ref,
      upstream_commit_sha: row.upstream_commit_sha,
      upstream_commit_url: row.upstream_commit_url,
      license_spdx: row.license_spdx,
      license_compatibility: row.license_compatibility,
      mirror_status: row.mirror_status,
      mirror_repo: row.mirror_repo,
      mirror_commit_sha: row.mirror_commit_sha,
      mirror_tag: row.mirror_tag,
      mirror_url: row.mirror_url,
    },
    security_scan: scanRow
      ? ({
          scanner_version: scanRow.scanner_version,
          score: scanRow.score,
          risk_level: scanRow.risk_level,
          license_detected: scanRow.license_detected,
          license_compatibility: scanRow.license_compatibility,
          summary: JSON.parse(scanRow.summary_json),
          findings: JSON.parse(scanRow.findings_json),
          scanned_at: scanRow.scanned_at,
        } as SecurityScanResult & { scanned_at: string })
      : null,
    files,
    published_at: row.published_at,
  };
}

export async function fetchVersionSkillContent(
  db: DbAdapter,
  contentStore: ContentStore,
  slug: string,
  versionOrLatest: string,
  allowUnpublished = false,
) {
  const row = await resolveSkillVersion(db, slug, versionOrLatest, allowUnpublished);
  const file = await contentStore.getFile(row.storage_prefix, 'SKILL.md');
  if (!file) {
    throw notFound('SKILL.md content is missing from storage');
  }
  const files = await db.query<SkillFileMeta>(
    `SELECT rel_path, file_kind, mime_type, size_bytes, sha256
     FROM skill_version_files
     WHERE version_id = ?
     ORDER BY rel_path ASC`,
    [row.id],
  );

  // Track usage analytics without coupling to any Agent runtime
  await db.execute('UPDATE skills SET api_fetch_count = api_fetch_count + 1 WHERE id = ?', [
    row.skill_id,
  ]);

  return {
    skill_slug: row.slug,
    version: row.version,
    status: row.status,
    integrity_sha256: row.integrity_sha256,
    etag: `"${file.sha256}"`,
    sha256: file.sha256,
    markdown: decoder.decode(file.content),
    frontmatter: JSON.parse(row.frontmatter_json) as SkillFrontmatter,
    resources: files.filter((f) => f.rel_path !== 'SKILL.md'),
  };
}

export async function fetchVersionResource(
  db: DbAdapter,
  contentStore: ContentStore,
  slug: string,
  versionOrLatest: string,
  rawRelPath: string,
  allowUnpublished = false,
) {
  let safeRel: string;
  try {
    safeRel = normalizeRelPath(rawRelPath);
  } catch {
    throw badRequest('Invalid resource path');
  }

  const row = await resolveSkillVersion(db, slug, versionOrLatest, allowUnpublished);
  const file = await contentStore.getFile(row.storage_prefix, safeRel);
  if (!file) {
    throw notFound(`Resource "${safeRel}" not found in ${slug}@${row.version}`);
  }

  return {
    skill_slug: row.slug,
    version: row.version,
    rel_path: safeRel,
    mime_type: file.mimeType,
    sha256: file.sha256,
    etag: `"${file.sha256}"`,
    size_bytes: file.sizeBytes,
    content: file.content,
  };
}

export async function buildVersionBundle(
  db: DbAdapter,
  contentStore: ContentStore,
  slug: string,
  versionOrLatest: string,
) {
  const row = await resolveSkillVersion(db, slug, versionOrLatest, false);
  const manifest = await contentStore.getManifest(row.storage_prefix);
  const files = await db.query<{ rel_path: string }>(
    'SELECT rel_path FROM skill_version_files WHERE version_id = ? ORDER BY rel_path ASC',
    [row.id],
  );

  const archiveEntries: Array<{ name: string; content: Uint8Array }> = [];
  const rootFolder = `${row.slug}-${row.version}`;

  if (manifest) {
    archiveEntries.push({
      name: `${rootFolder}/manifest.json`,
      content: encoder.encode(JSON.stringify(manifest, null, 2)),
    });
  }

  for (const f of files) {
    const obj = await contentStore.getFile(row.storage_prefix, f.rel_path);
    if (!obj) continue;
    archiveEntries.push({
      name: `${rootFolder}/${f.rel_path}`,
      content: obj.content,
    });
  }

  const tarGzBytes = await createTarGz(archiveEntries);
  await db.execute(
    'UPDATE skills SET bundle_download_count = bundle_download_count + 1 WHERE id = ?',
    [row.skill_id],
  );

  return {
    filename: `${row.slug}-${row.version}.tar.gz`,
    integrity_sha256: row.integrity_sha256,
    bytes: tarGzBytes,
  };
}

export async function listMySubmissions(db: DbAdapter, userId: string) {
  const rows = await db.query<{
    id: string;
    skill_id: string;
    skill_slug: string;
    skill_name: string;
    version: string;
    status: SkillVersionStatus;
    security_score: number;
    risk_level: RiskLevel;
    license_spdx: string;
    upstream_commit_sha: string;
    mirror_status: MirrorStatus;
    status_reason: string | null;
    created_at: string;
    published_at: string | null;
  }>(
    `SELECT v.id, v.skill_id, s.slug AS skill_slug, s.name AS skill_name,
            v.version, v.status, v.security_score, v.risk_level, v.license_spdx,
            v.upstream_commit_sha, v.mirror_status, v.status_reason, v.created_at, v.published_at
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     WHERE v.submitted_by = ?
     ORDER BY v.created_at DESC
     LIMIT 100`,
    [userId],
  );
  return rows;
}
