import { createPatch } from 'diff';
import type { DbAdapter } from '../db/adapter.js';
import { canTransitionVersion } from '../domain/rbac.js';
import type {
  AuthActor,
  LicenseCompatibility,
  MirrorStatus,
  RiskLevel,
  SkillVersionStatus,
} from '../domain/types.js';
import { isTextMime, type ContentStore } from '../storage/content-store.js';
import { generateId } from '../utils/crypto.js';
import { badRequest, notFound } from '../utils/errors.js';
import { recordAudit } from './audit.service.js';
import { mirrorVersionToCentralGitHub } from './mirror.service.js';
import { refreshSkillFtsIndex, type ServiceContext } from './skill.service.js';

const decoder = new TextDecoder();

export async function listReviewQueue(
  db: DbAdapter,
  options: { status?: SkillVersionStatus; riskLevel?: RiskLevel; page: number; limit: number },
) {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (options.status) {
    where.push('v.status = ?');
    params.push(options.status);
  } else {
    where.push(`v.status IN ('pending_review', 'changes_requested')`);
  }

  if (options.riskLevel) {
    where.push('v.risk_level = ?');
    params.push(options.riskLevel);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const offset = (options.page - 1) * options.limit;

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM skill_versions v ${whereSql}`,
    params,
  );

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
    license_compatibility: LicenseCompatibility;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    upstream_commit_sha: string;
    file_count: number;
    total_bytes: number;
    submitted_by_username: string;
    created_at: string;
  }>(
    `SELECT v.id, v.skill_id, s.slug AS skill_slug, s.name AS skill_name,
            v.version, v.status, v.security_score, v.risk_level, v.license_spdx,
            v.license_compatibility, s.github_owner, s.github_repo, s.github_url, s.github_subpath,
            v.upstream_commit_sha, v.file_count, v.total_bytes,
            u.username AS submitted_by_username, v.created_at
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     JOIN users u ON u.id = v.submitted_by
     ${whereSql}
     ORDER BY v.created_at ASC
     LIMIT ? OFFSET ?`,
    [...params, options.limit, offset],
  );

  return {
    items: rows,
    total: Number(countRow?.total ?? 0),
    page: options.page,
    limit: options.limit,
  };
}

export async function getReviewDetail(
  db: DbAdapter,
  contentStore: ContentStore,
  versionId: string,
) {
  const row = await db.queryOne<{
    id: string;
    skill_id: string;
    skill_slug: string;
    skill_name: string;
    skill_summary: string;
    is_curated: number;
    latest_published_version_id: string | null;
    version: string;
    status: SkillVersionStatus;
    storage_prefix: string;
    integrity_sha256: string;
    upstream_ref: string;
    upstream_commit_sha: string;
    upstream_commit_url: string;
    mirror_status: MirrorStatus;
    mirror_repo: string | null;
    mirror_tag: string | null;
    mirror_url: string | null;
    mirror_error: string | null;
    file_count: number;
    total_bytes: number;
    frontmatter_json: string;
    security_score: number;
    risk_level: RiskLevel;
    license_spdx: string;
    license_compatibility: LicenseCompatibility;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    submitted_by_username: string;
    status_reason: string | null;
    created_at: string;
  }>(
    `SELECT v.*, s.slug AS skill_slug, s.name AS skill_name, s.summary AS skill_summary,
            s.is_curated, s.latest_published_version_id,
            s.github_owner, s.github_repo, s.github_url, s.github_subpath,
            u.username AS submitted_by_username
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     JOIN users u ON u.id = v.submitted_by
     WHERE v.id = ?`,
    [versionId],
  );
  if (!row) {
    throw notFound('Version not found');
  }

  const files = await db.query<{
    rel_path: string;
    file_kind: string;
    mime_type: string;
    size_bytes: number;
    sha256: string;
  }>(
    `SELECT rel_path, file_kind, mime_type, size_bytes, sha256
     FROM skill_version_files
     WHERE version_id = ?
     ORDER BY CASE WHEN rel_path = 'SKILL.md' THEN 0 ELSE 1 END, rel_path ASC`,
    [versionId],
  );

  // Load text previews for review inspection (cap per file at 128 KB)
  const filePreviews: Array<{
    rel_path: string;
    file_kind: string;
    mime_type: string;
    size_bytes: number;
    sha256: string;
    text_content: string | null;
  }> = [];

  let currentSkillMd = '';
  for (const f of files) {
    let textContent: string | null = null;
    if (isTextMime(f.mime_type) && f.size_bytes <= 128 * 1024) {
      const obj = await contentStore.getFile(row.storage_prefix, f.rel_path);
      if (obj) {
        textContent = decoder.decode(obj.content);
        if (f.rel_path === 'SKILL.md') {
          currentSkillMd = textContent;
        }
      }
    }
    filePreviews.push({ ...f, text_content: textContent });
  }

  // Compute unified diff against latest published version if one exists and differs
  let diffPatch: string | null = null;
  let previousVersionLabel: string | null = null;
  if (row.latest_published_version_id && row.latest_published_version_id !== row.id) {
    const prev = await db.queryOne<{ version: string; storage_prefix: string }>(
      'SELECT version, storage_prefix FROM skill_versions WHERE id = ?',
      [row.latest_published_version_id],
    );
    if (prev) {
      previousVersionLabel = prev.version;
      const prevFile = await contentStore.getFile(prev.storage_prefix, 'SKILL.md');
      if (prevFile) {
        const prevText = decoder.decode(prevFile.content);
        diffPatch = createPatch(
          'SKILL.md',
          prevText,
          currentSkillMd,
          `v${prev.version}`,
          `v${row.version}`,
        );
      }
    }
  }

  const scan = await db.queryOne<{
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
     FROM security_scans WHERE version_id = ? ORDER BY scanned_at DESC LIMIT 1`,
    [versionId],
  );

  const history = await db.query<{
    id: string;
    reviewer_username: string;
    decision: string;
    comment: string;
    curated_grant: number;
    created_at: string;
  }>(
    `SELECT r.id, u.username AS reviewer_username, r.decision, r.comment, r.curated_grant, r.created_at
     FROM review_records r
     JOIN users u ON u.id = r.reviewer_id
     WHERE r.version_id = ?
     ORDER BY r.created_at DESC`,
    [versionId],
  );

  return {
    id: row.id,
    skill_id: row.skill_id,
    skill_slug: row.skill_slug,
    skill_name: row.skill_name,
    skill_summary: row.skill_summary,
    is_curated: row.is_curated === 1,
    version: row.version,
    status: row.status,
    status_reason: row.status_reason,
    integrity_sha256: row.integrity_sha256,
    submitted_by: row.submitted_by_username,
    frontmatter: JSON.parse(row.frontmatter_json),
    provenance: {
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
      mirror_tag: row.mirror_tag,
      mirror_url: row.mirror_url,
      mirror_error: row.mirror_error,
    },
    security_scan: scan
      ? {
          scanner_version: scan.scanner_version,
          score: scan.score,
          risk_level: scan.risk_level,
          license_detected: scan.license_detected,
          license_compatibility: scan.license_compatibility,
          summary: JSON.parse(scan.summary_json),
          findings: JSON.parse(scan.findings_json),
          scanned_at: scan.scanned_at,
        }
      : null,
    files: filePreviews,
    diff: diffPatch
      ? { previous_version: previousVersionLabel, unified_patch: diffPatch }
      : null,
    review_history: history.map((h) => ({
      ...h,
      curated_grant: h.curated_grant === 1,
    })),
    created_at: row.created_at,
  };
}

export async function submitReviewDecision(
  ctx: ServiceContext,
  reviewer: AuthActor,
  versionId: string,
  input: {
    decision: 'approve' | 'request_changes' | 'reject';
    comment: string;
    curated?: boolean;
    trigger_mirror?: boolean;
    acknowledge_critical_risk?: boolean;
  },
  ipAddress?: string | null,
) {
  const version = await ctx.db.queryOne<{
    id: string;
    skill_id: string;
    slug: string;
    version: string;
    status: SkillVersionStatus;
    risk_level: RiskLevel;
    license_spdx: string;
    frontmatter_json: string;
  }>(
    `SELECT v.id, v.skill_id, s.slug, v.version, v.status, v.risk_level, v.license_spdx, v.frontmatter_json
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     WHERE v.id = ?`,
    [versionId],
  );
  if (!version) {
    throw notFound('Skill version not found');
  }

  const targetStatus: SkillVersionStatus =
    input.decision === 'approve'
      ? 'published'
      : input.decision === 'request_changes'
        ? 'changes_requested'
        : 'rejected';

  if (!canTransitionVersion(version.status, targetStatus)) {
    throw badRequest(`Cannot transition version from "${version.status}" to "${targetStatus}"`);
  }

  if (input.decision === 'approve') {
    if (version.risk_level === 'critical') {
      if (input.curated) {
        throw badRequest('Versions with critical security findings cannot be granted Curated status');
      }
      if (!input.acknowledge_critical_risk) {
        throw badRequest(
          'Explicit acknowledge_critical_risk=true is required to approve a critical-risk version',
        );
      }
    }
  }

  const now = new Date().toISOString();
  const curatedGrant = input.decision === 'approve' && input.curated ? 1 : 0;

  if (input.decision === 'approve') {
    const fm = JSON.parse(version.frontmatter_json) as { name?: string; description?: string };
    await ctx.db.batch([
      {
        sql: `UPDATE skill_versions
              SET status = 'published', published_at = ?, status_reason = NULL, updated_at = ?
              WHERE id = ?`,
        params: [now, now, versionId],
      },
      {
        sql: `UPDATE skills
              SET latest_published_version_id = ?,
                  license_spdx = ?,
                  name = COALESCE(NULLIF(?, ''), name),
                  summary = COALESCE(NULLIF(?, ''), summary),
                  is_curated = CASE WHEN ? = 1 THEN 1 ELSE is_curated END,
                  updated_at = ?
              WHERE id = ?`,
        params: [
          versionId,
          version.license_spdx,
          fm.name ?? '',
          fm.description ?? '',
          curatedGrant,
          now,
          version.skill_id,
        ],
      },
      {
        sql: `INSERT INTO review_records (id, version_id, reviewer_id, decision, comment, curated_grant, created_at)
              VALUES (?, ?, ?, 'approve', ?, ?, ?)`,
        params: [generateId('rev'), versionId, reviewer.userId, input.comment.trim(), curatedGrant, now],
      },
    ]);

    await refreshSkillFtsIndex(ctx.db, ctx.contentStore, version.skill_id);

    let mirrorResult = null;
    if (input.trigger_mirror !== false) {
      mirrorResult = await mirrorVersionToCentralGitHub(
        ctx.db,
        ctx.contentStore,
        ctx.config,
        versionId,
        reviewer.userId,
        ctx.fetchImpl,
      );
    }

    await recordAudit(ctx.db, {
      actorUserId: reviewer.userId,
      action: 'skill.version.approved',
      targetType: 'skill_version',
      targetId: versionId,
      metadata: {
        slug: version.slug,
        version: version.version,
        curated: curatedGrant === 1,
        mirror_status: mirrorResult?.status ?? 'skipped',
      },
      ipAddress,
    });

    return {
      version_id: versionId,
      skill_slug: version.slug,
      version: version.version,
      status: 'published' as SkillVersionStatus,
      curated: curatedGrant === 1,
      mirror: mirrorResult,
    };
  }

  await ctx.db.batch([
    {
      sql: `UPDATE skill_versions SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?`,
      params: [targetStatus, input.comment.trim(), now, versionId],
    },
    {
      sql: `INSERT INTO review_records (id, version_id, reviewer_id, decision, comment, curated_grant, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)`,
      params: [
        generateId('rev'),
        versionId,
        reviewer.userId,
        input.decision,
        input.comment.trim(),
        now,
      ],
    },
  ]);

  await recordAudit(ctx.db, {
    actorUserId: reviewer.userId,
    action: `skill.version.${input.decision}`,
    targetType: 'skill_version',
    targetId: versionId,
    metadata: { slug: version.slug, version: version.version, comment: input.comment.trim() },
    ipAddress,
  });

  return {
    version_id: versionId,
    skill_slug: version.slug,
    version: version.version,
    status: targetStatus,
  };
}

export async function setPublishedVersionLifecycle(
  ctx: ServiceContext,
  reviewer: AuthActor,
  slug: string,
  versionLabel: string,
  action: 'deprecate' | 'yank',
  reason: string,
  ipAddress?: string | null,
) {
  const row = await ctx.db.queryOne<{
    id: string;
    skill_id: string;
    status: SkillVersionStatus;
    latest_published_version_id: string | null;
  }>(
    `SELECT v.id, v.skill_id, v.status, s.latest_published_version_id
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     WHERE s.slug = ? AND v.version = ?`,
    [slug, versionLabel],
  );
  if (!row) {
    throw notFound(`Version ${slug}@${versionLabel} not found`);
  }

  const targetStatus: SkillVersionStatus = action === 'deprecate' ? 'deprecated' : 'yanked';
  if (!canTransitionVersion(row.status, targetStatus)) {
    throw badRequest(`Cannot ${action} version in status "${row.status}"`);
  }

  const now = new Date().toISOString();

  await ctx.db.batch([
    {
      sql: `UPDATE skill_versions SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?`,
      params: [targetStatus, reason.trim(), now, row.id],
    },
    {
      sql: `INSERT INTO review_records (id, version_id, reviewer_id, decision, comment, curated_grant, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)`,
      params: [generateId('rev'), row.id, reviewer.userId, action, reason.trim(), now],
    },
  ]);

  // If yanking the active latest published version, roll back latest_published_version_id to next latest published version
  if (action === 'yank' && row.latest_published_version_id === row.id) {
    const fallback = await ctx.db.queryOne<{ id: string }>(
      `SELECT id FROM skill_versions
       WHERE skill_id = ? AND status IN ('published', 'deprecated') AND id != ?
       ORDER BY published_at DESC, created_at DESC LIMIT 1`,
      [row.skill_id, row.id],
    );
    await ctx.db.execute(
      'UPDATE skills SET latest_published_version_id = ?, updated_at = ? WHERE id = ?',
      [fallback?.id ?? null, now, row.skill_id],
    );
    await refreshSkillFtsIndex(ctx.db, ctx.contentStore, row.skill_id);
  }

  await recordAudit(ctx.db, {
    actorUserId: reviewer.userId,
    action: action === 'yank' ? 'skill.version.yanked' : 'skill.version.deprecated',
    targetType: 'skill_version',
    targetId: row.id,
    metadata: { slug, version: versionLabel, reason: reason.trim() },
    ipAddress,
  });

  return {
    skill_slug: slug,
    version: versionLabel,
    status: targetStatus,
    reason: reason.trim(),
  };
}
