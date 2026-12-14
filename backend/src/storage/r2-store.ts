import type { R2Bucket } from '../db/cf-types.js';
import type { VersionManifest } from '../domain/types.js';
import { sha256Hex } from '../utils/crypto.js';
import {
  detectMimeType,
  normalizeRelPath,
  type ContentStore,
  type SkillFilePayload,
  type StoredFileObject,
} from './content-store.js';

export class R2ContentStore implements ContentStore {
  readonly driverName = 'r2' as const;

  constructor(private readonly bucket: R2Bucket) {}

  private manifestKey(storagePrefix: string): string {
    return `${storagePrefix}/manifest.json`;
  }

  private fileKey(storagePrefix: string, relPath: string): string {
    return `${storagePrefix}/files/${normalizeRelPath(relPath)}`;
  }

  async putVersion(
    storagePrefix: string,
    manifest: VersionManifest,
    files: SkillFilePayload[],
  ): Promise<void> {
    await this.bucket.put(this.manifestKey(storagePrefix), JSON.stringify(manifest, null, 2), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    for (const file of files) {
      await this.bucket.put(this.fileKey(storagePrefix, file.relPath), file.content, {
        httpMetadata: {
          contentType: file.mimeType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
        customMetadata: {
          sha256: file.sha256,
        },
      });
    }
  }

  async getFile(storagePrefix: string, relPath: string): Promise<StoredFileObject | null> {
    const safeRel = normalizeRelPath(relPath);
    const obj = await this.bucket.get(this.fileKey(storagePrefix, safeRel));
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    const content = new Uint8Array(buf);
    const sha256 = obj.customMetadata?.sha256 ?? (await sha256Hex(content));
    return {
      relPath: safeRel,
      content,
      mimeType: obj.httpMetadata?.contentType ?? detectMimeType(safeRel),
      sha256,
      sizeBytes: content.byteLength,
    };
  }

  async getManifest(storagePrefix: string): Promise<VersionManifest | null> {
    const obj = await this.bucket.get(this.manifestKey(storagePrefix));
    if (!obj) return null;
    const raw = await obj.text();
    return JSON.parse(raw) as VersionManifest;
  }

  async deleteVersion(storagePrefix: string): Promise<void> {
    const manifest = await this.getManifest(storagePrefix);
    const keys = [this.manifestKey(storagePrefix)];
    if (manifest) {
      for (const f of manifest.files) {
        keys.push(this.fileKey(storagePrefix, f.rel_path));
      }
    }
    await this.bucket.delete(keys);
  }
}
