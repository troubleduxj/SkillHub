import { detectMimeType, normalizeRelPath } from '../storage/content-store.js';
import { base64ToBytes } from '../utils/crypto.js';
import { badRequest, unprocessable } from '../utils/errors.js';

export interface ParsedGitHubSource {
  owner: string;
  repo: string;
  ref?: string;
  subpath: string;
  canonicalRepoUrl: string;
}

export interface FetchedGitHubFile {
  relPath: string;
  content: Uint8Array;
  mimeType: string;
}

export interface GitHubSkillSnapshot {
  owner: string;
  repo: string;
  repoUrl: string;
  defaultBranch: string;
  ref: string;
  subpath: string;
  commitSha: string;
  commitUrl: string;
  repoLicenseSpdx: string | null;
  repoLicenseUrl: string | null;
  licenseFileText: string | null;
  files: FetchedGitHubFile[];
  skippedSpecialEntries: Array<{ path: string; reason: string }>;
}

export function parseGitHubUrl(
  rawUrl: string,
  explicitSubpath?: string,
  explicitRef?: string,
): ParsedGitHubSource {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw badRequest('Invalid GitHub repository URL');
  }

  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    throw badRequest('Only public github.com repository URLs are supported');
  }

  const segments = url.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);

  if (segments.length < 2) {
    throw badRequest('GitHub URL must include owner and repository name (e.g. https://github.com/owner/repo)');
  }

  const owner = segments[0]!;
  const repo = segments[1]!.replace(/\.git$/i, '');

  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw badRequest('Invalid GitHub owner or repository name');
  }

  let ref = explicitRef?.trim() || undefined;
  let subpath = explicitSubpath?.trim().replace(/^\/+|\/+$/g, '') ?? '';

  if (segments.length >= 4 && (segments[2] === 'tree' || segments[2] === 'blob')) {
    if (!ref) {
      ref = decodeURIComponent(segments[3]!);
    }
    if (!subpath && segments.length > 4) {
      const rest = segments.slice(4).map((s) => decodeURIComponent(s));
      if (segments[2] === 'blob' && rest[rest.length - 1]?.toLowerCase() === 'skill.md') {
        rest.pop();
      }
      subpath = rest.join('/');
    }
  }

  if (subpath) {
    subpath = normalizeRelPath(subpath);
  }

  return {
    owner,
    repo,
    ref,
    subpath,
    canonicalRepoUrl: `https://github.com/${owner}/${repo}`,
  };
}

interface GitHubRepoResponse {
  html_url: string;
  default_branch: string;
  private?: boolean;
  license?: {
    spdx_id?: string | null;
    url?: string | null;
  } | null;
}

interface GitHubCommitResponse {
  sha: string;
  html_url: string;
  commit: {
    tree: {
      sha: string;
    };
  };
}

interface GitHubTreeEntry {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

interface GitHubTreeResponse {
  sha: string;
  truncated?: boolean;
  tree: GitHubTreeEntry[];
}

interface GitHubBlobResponse {
  content: string;
  encoding: string;
}

function buildGitHubHeaders(githubToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SkillHub-Registry/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (githubToken) {
    headers.Authorization = `Bearer ${githubToken}`;
  }
  return headers;
}

async function ghJson<T>(
  url: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<T> {
  const res = await fetchImpl(url, { headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 404) {
      throw badRequest(`GitHub resource not found: ${url}`, { status: 404 });
    }
    if (res.status === 403 && text.toLowerCase().includes('rate limit')) {
      throw unprocessable('GitHub API rate limit exceeded. Configure GITHUB_TOKEN for higher limits.', {
        status: 403,
      });
    }
    throw unprocessable(`GitHub API request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function fetchGitHubSkillSnapshot(
  source: ParsedGitHubSource,
  options: {
    githubToken?: string;
    fetchImpl?: typeof fetch;
    maxFiles?: number;
    maxFileBytes?: number;
    maxTotalBytes?: number;
  } = {},
): Promise<GitHubSkillSnapshot> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = buildGitHubHeaders(options.githubToken);
  const maxFiles = options.maxFiles ?? 100;
  const maxFileBytes = options.maxFileBytes ?? 512 * 1024;
  const maxTotalBytes = options.maxTotalBytes ?? 2 * 1024 * 1024;

  // 1. Fetch repository metadata
  const repoInfo = await ghJson<GitHubRepoResponse>(
    `https://api.github.com/repos/${source.owner}/${source.repo}`,
    headers,
    fetchImpl,
  );

  const effectiveRef = source.ref || repoInfo.default_branch || 'main';

  // 2. Resolve exact immutable commit SHA and root tree SHA
  const commitInfo = await ghJson<GitHubCommitResponse>(
    `https://api.github.com/repos/${source.owner}/${source.repo}/commits/${encodeURIComponent(effectiveRef)}`,
    headers,
    fetchImpl,
  );

  // 3. Fetch recursive Git tree (metadata only — zero heavy tarball decompression)
  const treeInfo = await ghJson<GitHubTreeResponse>(
    `https://api.github.com/repos/${source.owner}/${source.repo}/git/trees/${commitInfo.commit.tree.sha}?recursive=1`,
    headers,
    fetchImpl,
  );

  const prefix = source.subpath ? `${source.subpath}/` : '';
  const selectedBlobs: Array<{ entry: GitHubTreeEntry; relPath: string }> = [];
  const skippedSpecialEntries: Array<{ path: string; reason: string }> = [];
  let rootLicenseEntry: GitHubTreeEntry | null = null;

  for (const entry of treeInfo.tree) {
    // Track repo-root LICENSE file for license detection even when importing a subpath
    if (
      entry.type === 'blob' &&
      !entry.path.includes('/') &&
      /^license(\.md|\.txt)?$/i.test(entry.path)
    ) {
      rootLicenseEntry = entry;
    }

    if (prefix) {
      if (!entry.path.startsWith(prefix)) continue;
    }

    const rawRel = prefix ? entry.path.slice(prefix.length) : entry.path;
    if (!rawRel) continue;

    if (entry.type === 'tree') continue;

    // Deterministically reject symlinks (120000) and submodules (160000) before downloading
    if (entry.mode === '120000') {
      skippedSpecialEntries.push({ path: rawRel, reason: 'Symbolic link rejected for security' });
      continue;
    }
    if (entry.type === 'commit' || entry.mode === '160000') {
      skippedSpecialEntries.push({ path: rawRel, reason: 'Git submodule rejected for security' });
      continue;
    }

    let safeRel: string;
    try {
      safeRel = normalizeRelPath(rawRel);
    } catch {
      skippedSpecialEntries.push({ path: rawRel, reason: 'Unsafe or invalid relative path' });
      continue;
    }

    // Ignore internal .git or OS junk files
    if (safeRel.startsWith('.git/') || safeRel.endsWith('/.DS_Store') || safeRel === '.DS_Store') {
      continue;
    }

    selectedBlobs.push({ entry, relPath: safeRel });
  }

  if (selectedBlobs.length === 0) {
    throw badRequest(
      source.subpath
        ? `No files found under subpath "${source.subpath}" in ${source.owner}/${source.repo}@${effectiveRef}`
        : `No files found in ${source.owner}/${source.repo}@${effectiveRef}`,
    );
  }

  if (selectedBlobs.length > maxFiles) {
    throw unprocessable(
      `Skill directory contains ${selectedBlobs.length} files, exceeding limit of ${maxFiles}. Specify a narrower subpath if importing from a monorepo.`,
    );
  }

  const estimatedTotal = selectedBlobs.reduce((sum, item) => sum + (item.entry.size ?? 0), 0);
  if (estimatedTotal > maxTotalBytes * 2) {
    throw unprocessable(
      `Skill directory size (${estimatedTotal} bytes) exceeds maximum import limit.`,
    );
  }

  // Helper to download a single blob pinned to immutable commit SHA
  const downloadEntry = async (entry: GitHubTreeEntry): Promise<Uint8Array> => {
    if (options.githubToken) {
      const blob = await ghJson<GitHubBlobResponse>(
        `https://api.github.com/repos/${source.owner}/${source.repo}/git/blobs/${entry.sha}`,
        headers,
        fetchImpl,
      );
      if (blob.encoding === 'base64') {
        return base64ToBytes(blob.content.replace(/\s+/g, ''));
      }
      return new TextEncoder().encode(blob.content);
    }

    const encodedPath = entry.path
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    const rawUrl = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${commitInfo.sha}/${encodedPath}`;
    const res = await fetchImpl(rawUrl, {
      headers: { 'User-Agent': 'SkillHub-Registry/1.0' },
    });
    if (!res.ok) {
      throw unprocessable(`Failed to download ${entry.path} from GitHub (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  };

  // 4. Download selected files with strict byte budget enforcement
  const files: FetchedGitHubFile[] = [];
  let runningBytes = 0;
  let licenseFileText: string | null = null;
  const textDecoder = new TextDecoder();

  for (const item of selectedBlobs) {
    if ((item.entry.size ?? 0) > maxFileBytes * 2) {
      throw unprocessable(
        `File "${item.relPath}" (${item.entry.size} bytes) exceeds per-file import limit.`,
      );
    }
    const content = await downloadEntry(item.entry);
    runningBytes += content.byteLength;
    if (runningBytes > maxTotalBytes * 2) {
      throw unprocessable(`Downloaded Skill bundle exceeds maximum total size limit.`);
    }
    files.push({
      relPath: item.relPath,
      content,
      mimeType: detectMimeType(item.relPath),
    });

    if (/^license(\.md|\.txt)?$/i.test(item.relPath)) {
      licenseFileText = textDecoder.decode(content);
    }
  }

  // Fetch repo-root LICENSE if not already present inside skill subpath
  if (!licenseFileText && rootLicenseEntry && (rootLicenseEntry.size ?? 0) <= 64 * 1024) {
    try {
      const licBytes = await downloadEntry(rootLicenseEntry);
      licenseFileText = textDecoder.decode(licBytes);
    } catch {
      // Non-fatal
    }
  }

  return {
    owner: source.owner,
    repo: source.repo,
    repoUrl: repoInfo.html_url || source.canonicalRepoUrl,
    defaultBranch: repoInfo.default_branch || 'main',
    ref: effectiveRef,
    subpath: source.subpath,
    commitSha: commitInfo.sha,
    commitUrl:
      commitInfo.html_url || `https://github.com/${source.owner}/${source.repo}/commit/${commitInfo.sha}`,
    repoLicenseSpdx: repoInfo.license?.spdx_id ?? null,
    repoLicenseUrl: repoInfo.license?.url ?? null,
    licenseFileText,
    files,
    skippedSpecialEntries,
  };
}
