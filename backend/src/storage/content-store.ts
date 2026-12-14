import type { SkillFileMeta, StorageDriverName, VersionManifest } from '../domain/types.js';
import { sha256Hex } from '../utils/crypto.js';

export interface SkillFilePayload {
  relPath: string;
  content: Uint8Array;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
}

export interface StoredFileObject {
  relPath: string;
  content: Uint8Array;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
}

export interface ContentStore {
  readonly driverName: StorageDriverName;
  putVersion(
    storagePrefix: string,
    manifest: VersionManifest,
    files: SkillFilePayload[],
  ): Promise<void>;
  getFile(storagePrefix: string, relPath: string): Promise<StoredFileObject | null>;
  getManifest(storagePrefix: string): Promise<VersionManifest | null>;
  deleteVersion(storagePrefix: string): Promise<void>;
}

export function normalizeRelPath(inputPath: string): string {
  const unified = inputPath.replace(/\\/g, '/').trim();
  if (!unified || unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) {
    throw new Error(`Invalid relative path: ${inputPath}`);
  }
  if (unified.includes('\0')) {
    throw new Error(`Null byte forbidden in path: ${inputPath}`);
  }
  const segments = unified.split('/').filter((s) => s.length > 0 && s !== '.');
  if (segments.length === 0) {
    throw new Error(`Empty relative path: ${inputPath}`);
  }
  for (const seg of segments) {
    if (seg === '..' || seg === '.' || seg.includes(':')) {
      throw new Error(`Path traversal or forbidden segment detected: ${inputPath}`);
    }
  }
  return segments.join('/');
}

export function makeStoragePrefix(slug: string, version: string): string {
  const safeSlug = slug.replace(/[^a-z0-9._-]/gi, '_');
  const safeVer = version.replace(/[^a-z0-9._+-]/gi, '_');
  return `skills/${safeSlug}/${safeVer}`;
}

export function detectMimeType(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown; charset=utf-8';
  if (lower.endsWith('.txt') || lower.endsWith('license')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'application/yaml; charset=utf-8';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'text/typescript; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs'))
    return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.py')) return 'text/x-python; charset=utf-8';
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) return 'text/x-shellscript; charset=utf-8';
  if (lower.endsWith('.sql')) return 'application/sql; charset=utf-8';
  if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

export function isTextMime(mimeType: string): boolean {
  return (
    mimeType.startsWith('text/') ||
    mimeType.startsWith('application/json') ||
    mimeType.startsWith('application/yaml') ||
    mimeType.startsWith('application/sql') ||
    mimeType.startsWith('application/xml') ||
    mimeType === 'image/svg+xml'
  );
}

export async function computeIntegrityHash(files: Pick<SkillFileMeta, 'rel_path' | 'sha256'>[]): Promise<string> {
  const canonical = [...files]
    .sort((a, b) => a.rel_path.localeCompare(b.rel_path))
    .map((f) => `${f.rel_path}:${f.sha256}`)
    .join('\n');
  return sha256Hex(canonical);
}
