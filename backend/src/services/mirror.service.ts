import type { RuntimeConfig } from '../config/runtime.js';
import type { DbAdapter } from '../db/adapter.js';
import type { MirrorStatus } from '../domain/types.js';
import type { ContentStore } from '../storage/content-store.js';
import { bytesToBase64 } from '../utils/crypto.js';
import { notFound } from '../utils/errors.js';
import { recordAudit } from './audit.service.js';

export interface MirrorResult {
  status: MirrorStatus;
  mirror_repo: string | null;
  mirror_commit_sha: string | null;
  mirror_tag: string | null;
  mirror_url: string | null;
  message: string;
}

interface VersionMirrorRow {
  id: string;
  skill_id: string;
  slug: string;
  skill_name: string;
  version: string;
  status: string;
  storage_prefix: string;
  integrity_sha256: string;
  upstream_ref: string;
  upstream_commit_sha: string;
  upstream_commit_url: string;
  license_spdx: string;
  security_score: number;
  risk_level: string;
  github_owner: string;
  github_repo: string;
  github_url: string;
  github_subpath: string;
}

interface VersionFileRow {
  rel_path: string;
  sha256: string;
  size_bytes: number;
}

async function ghApi<T>(
  url: string,
  token: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<T> {
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'SkillHub-Mirror/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub Mirror API ${res.status}: ${body.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

export async function mirrorVersionToCentralGitHub(
  db: DbAdapter,
  contentStore: ContentStore,
  config: RuntimeConfig,
  versionId: string,
  actorUserId?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<MirrorResult> {
  const row = await db.queryOne<VersionMirrorRow>(
    `SELECT v.id, v.skill_id, s.slug, s.name AS skill_name, v.version, v.status,
            v.storage_prefix, v.integrity_sha256, v.upstream_ref, v.upstream_commit_sha,
            v.upstream_commit_url, v.license_spdx, v.security_score, v.risk_level,
            s.github_owner, s.github_repo, s.github_url, s.github_subpath
     FROM skill_versions v
     JOIN skills s ON s.id = v.skill_id
     WHERE v.id = ?`,
    [versionId],
  );
  if (!row) {
    throw notFound('Skill version not found');
  }

  const now = new Date().toISOString();

  // Graceful fallback when central GitHub repo/token is not configured
  if (!config.centralGithubRepo || !config.centralGithubToken) {
    await db.execute(
      `UPDATE skill_versions
       SET mirror_status = 'local_archived', mirror_error = NULL, updated_at = ?
       WHERE id = ?`,
      [now, versionId],
    );
    return {
      status: 'local_archived',
      mirror_repo: null,
      mirror_commit_sha: null,
      mirror_tag: null,
      mirror_url: null,
      message:
        'Version archived immutably in SkillHub store. Configure CENTRAL_GITHUB_REPO and CENTRAL_GITHUB_TOKEN to enable GitHub curated repo mirroring.',
    };
  }

  const repoParts = config.centralGithubRepo.split('/').filter(Boolean);
  if (repoParts.length !== 2) {
    const errMsg = `Invalid CENTRAL_GITHUB_REPO format "${config.centralGithubRepo}". Expected "owner/repo".`;
    await db.execute(
      `UPDATE skill_versions SET mirror_status = 'failed', mirror_error = ?, updated_at = ? WHERE id = ?`,
      [errMsg, now, versionId],
    );
    return {
      status: 'failed',
      mirror_repo: config.centralGithubRepo,
      mirror_commit_sha: null,
      mirror_tag: null,
      mirror_url: null,
      message: errMsg,
    };
  }

  const [centralOwner, centralRepo] = repoParts;
  const apiBase = `https://api.github.com/repos/${centralOwner}/${centralRepo}`;
  const branch = config.centralGithubBranch || 'main';
  const tagName = `skill/${row.slug}@${row.version}`;
  const targetDir = `registry/${row.slug}/${row.version}`;

  try {
    // 1. Read head commit & base tree of central curated repo
    const refData = await ghApi<{ object: { sha: string } }>(
      `${apiBase}/git/ref/heads/${encodeURIComponent(branch)}`,
      config.centralGithubToken,
      { method: 'GET' },
      fetchImpl,
    );
    const baseCommitSha = refData.object.sha;

    const commitData = await ghApi<{ tree: { sha: string } }>(
      `${apiBase}/git/commits/${baseCommitSha}`,
      config.centralGithubToken,
      { method: 'GET' },
      fetchImpl,
    );

    // 2. Upload all immutable version files + provenance metadata as Git blobs
    const files = await db.query<VersionFileRow>(
      'SELECT rel_path, sha256, size_bytes FROM skill_version_files WHERE version_id = ? ORDER BY rel_path ASC',
      [versionId],
    );

    const treeItems: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];

    for (const file of files) {
      const stored = await contentStore.getFile(row.storage_prefix, file.rel_path);
      if (!stored) {
        throw new Error(`Missing stored content for ${file.rel_path}`);
      }
      const blobRes = await ghApi<{ sha: string }>(
        `${apiBase}/git/blobs`,
        config.centralGithubToken,
        {
          method: 'POST',
          body: JSON.stringify({
            content: bytesToBase64(stored.content),
            encoding: 'base64',
          }),
        },
        fetchImpl,
      );
      treeItems.push({
        path: `${targetDir}/${file.rel_path}`,
        mode: '100644',
        type: 'blob',
        sha: blobRes.sha,
      });
    }

    const provenanceDoc = {
      schema: 'skillhub.provenance/v1',
      skill_slug: row.slug,
      skill_name: row.skill_name,
      version: row.version,
      integrity_sha256: row.integrity_sha256,
      license_spdx: row.license_spdx,
      security_score: row.security_score,
      risk_level: row.risk_level,
      upstream: {
        owner: row.github_owner,
        repo: row.github_repo,
        url: row.github_url,
        subpath: row.github_subpath,
        ref: row.upstream_ref,
        commit_sha: row.upstream_commit_sha,
        commit_url: row.upstream_commit_url,
      },
      mirrored_at: now,
    };

    const provBlob = await ghApi<{ sha: string }>(
      `${apiBase}/git/blobs`,
      config.centralGithubToken,
      {
        method: 'POST',
        body: JSON.stringify({
          content: JSON.stringify(provenanceDoc, null, 2),
          encoding: 'utf-8',
        }),
      },
      fetchImpl,
    );

    treeItems.push({
      path: `${targetDir}/SKILLHUB_PROVENANCE.json`,
      mode: '100644',
      type: 'blob',
      sha: provBlob.sha,
    });

    // 3. Create new tree & commit atomically
    const newTree = await ghApi<{ sha: string }>(
      `${apiBase}/git/trees`,
      config.centralGithubToken,
      {
        method: 'POST',
        body: JSON.stringify({
          base_tree: commitData.tree.sha,
          tree: treeItems,
        }),
      },
      fetchImpl,
    );

    const newCommit = await ghApi<{ sha: string }>(
      `${apiBase}/git/commits`,
      config.centralGithubToken,
      {
        method: 'POST',
        body: JSON.stringify({
          message: `mirror(${row.slug}): archive v${row.version} from ${row.github_owner}/${row.github_repo}@${row.upstream_commit_sha.slice(0, 7)}`,
          tree: newTree.sha,
          parents: [baseCommitSha],
        }),
      },
      fetchImpl,
    );

    // 4. Advance central branch and create immutable version tag
    await ghApi(
      `${apiBase}/git/refs/heads/${encodeURIComponent(branch)}`,
      config.centralGithubToken,
      {
        method: 'PATCH',
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      },
      fetchImpl,
    );

    await ghApi(
      `${apiBase}/git/refs`,
      config.centralGithubToken,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: `refs/tags/${tagName}`,
          sha: newCommit.sha,
        }),
      },
      fetchImpl,
    );

    const mirrorUrl = `https://github.com/${centralOwner}/${centralRepo}/tree/${encodeURIComponent(tagName)}/${targetDir}`;

    await db.execute(
      `UPDATE skill_versions
       SET mirror_status = 'mirrored',
           mirror_repo = ?,
           mirror_commit_sha = ?,
           mirror_tag = ?,
           mirror_url = ?,
           mirror_error = NULL,
           updated_at = ?
       WHERE id = ?`,
      [config.centralGithubRepo, newCommit.sha, tagName, mirrorUrl, now, versionId],
    );

    await recordAudit(db, {
      actorUserId: actorUserId ?? null,
      action: 'skill.version.mirrored',
      targetType: 'skill_version',
      targetId: versionId,
      metadata: {
        slug: row.slug,
        version: row.version,
        mirror_repo: config.centralGithubRepo,
        mirror_tag: tagName,
        mirror_commit_sha: newCommit.sha,
      },
    });

    return {
      status: 'mirrored',
      mirror_repo: config.centralGithubRepo,
      mirror_commit_sha: newCommit.sha,
      mirror_tag: tagName,
      mirror_url: mirrorUrl,
      message: `Mirrored to ${config.centralGithubRepo} at tag ${tagName}`,
    };
  } catch (err) {
    const errMsg = (err as Error).message || 'Unknown GitHub mirror error';
    await db.execute(
      `UPDATE skill_versions
       SET mirror_status = 'failed',
           mirror_repo = ?,
           mirror_error = ?,
           updated_at = ?
       WHERE id = ?`,
      [config.centralGithubRepo, errMsg, now, versionId],
    );
    return {
      status: 'failed',
      mirror_repo: config.centralGithubRepo,
      mirror_commit_sha: null,
      mirror_tag: null,
      mirror_url: null,
      message: errMsg,
    };
  }
}
