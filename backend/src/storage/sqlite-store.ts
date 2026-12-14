import type { DbAdapter, DbStatement } from '../db/adapter.js';
import type { VersionManifest } from '../domain/types.js';
import { base64ToBytes, bytesToBase64, sha256Hex } from '../utils/crypto.js';
import {
  isTextMime,
  normalizeRelPath,
  type ContentStore,
  type SkillFilePayload,
  type StoredFileObject,
} from './content-store.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface BlobRow {
  storage_key: string;
  content_type: string;
  encoding: 'utf8' | 'base64';
  content: string;
  size_bytes: number;
  sha256: string;
}

export class SqliteContentStore implements ContentStore {
  readonly driverName = 'sqlite' as const;

  constructor(private readonly db: DbAdapter) {}

  private manifestKey(storagePrefix: string): string {
    return `${storagePrefix}/manifest.json`;
  }

  private fileKey(storagePrefix: string, relPath: string): string {
    const safe = normalizeRelPath(relPath);
    return `${storagePrefix}/files/${safe}`;
  }

  async putVersion(
    storagePrefix: string,
    manifest: VersionManifest,
    files: SkillFilePayload[],
  ): Promise<void> {
    const now = new Date().toISOString();
    const manifestJson = JSON.stringify(manifest, null, 2);
    const manifestBytes = encoder.encode(manifestJson);
    const manifestSha = await sha256Hex(manifestBytes);

    const statements: DbStatement[] = [
      {
        sql: `INSERT OR REPLACE INTO skill_version_blobs
              (storage_key, content_type, encoding, content, size_bytes, sha256, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          this.manifestKey(storagePrefix),
          'application/json; charset=utf-8',
          'utf8',
          manifestJson,
          manifestBytes.byteLength,
          manifestSha,
          now,
        ],
      },
    ];

    for (const file of files) {
      const safeRel = normalizeRelPath(file.relPath);
      const useUtf8 = isTextMime(file.mimeType);
      const encoding: 'utf8' | 'base64' = useUtf8 ? 'utf8' : 'base64';
      const serialized = useUtf8 ? decoder.decode(file.content) : bytesToBase64(file.content);

      statements.push({
        sql: `INSERT OR REPLACE INTO skill_version_blobs
              (storage_key, content_type, encoding, content, size_bytes, sha256, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          this.fileKey(storagePrefix, safeRel),
          file.mimeType,
          encoding,
          serialized,
          file.sizeBytes,
          file.sha256,
          now,
        ],
      });
    }

    await this.db.batch(statements);
  }

  async getFile(storagePrefix: string, relPath: string): Promise<StoredFileObject | null> {
    const safeRel = normalizeRelPath(relPath);
    const row = await this.db.queryOne<BlobRow>(
      `SELECT storage_key, content_type, encoding, content, size_bytes, sha256
       FROM skill_version_blobs WHERE storage_key = ?`,
      [this.fileKey(storagePrefix, safeRel)],
    );
    if (!row) return null;
    const content =
      row.encoding === 'utf8' ? encoder.encode(row.content) : base64ToBytes(row.content);
    return {
      relPath: safeRel,
      content,
      mimeType: row.content_type,
      sha256: row.sha256,
      sizeBytes: row.size_bytes,
    };
  }

  async getManifest(storagePrefix: string): Promise<VersionManifest | null> {
    const row = await this.db.queryOne<BlobRow>(
      `SELECT content FROM skill_version_blobs WHERE storage_key = ?`,
      [this.manifestKey(storagePrefix)],
    );
    if (!row) return null;
    return JSON.parse(row.content) as VersionManifest;
  }

  async deleteVersion(storagePrefix: string): Promise<void> {
    await this.db.execute(`DELETE FROM skill_version_blobs WHERE storage_key LIKE ?`, [
      `${storagePrefix}/%`,
    ]);
  }
}
