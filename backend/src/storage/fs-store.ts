import fs from 'node:fs/promises';
import path from 'node:path';
import type { VersionManifest } from '../domain/types.js';
import { sha256Hex } from '../utils/crypto.js';
import {
  detectMimeType,
  normalizeRelPath,
  type ContentStore,
  type SkillFilePayload,
  type StoredFileObject,
} from './content-store.js';

export class FsContentStore implements ContentStore {
  readonly driverName = 'fs' as const;
  private readonly vaultRoot: string;

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot);
  }

  private resolveSafeDir(storagePrefix: string): string {
    const safePrefix = normalizeRelPath(storagePrefix);
    const resolved = path.resolve(this.vaultRoot, safePrefix);
    if (resolved !== this.vaultRoot && !resolved.startsWith(this.vaultRoot + path.sep)) {
      throw new Error(`Storage prefix escapes vault root: ${storagePrefix}`);
    }
    return resolved;
  }

  private resolveSafeFile(baseDir: string, relPath: string): string {
    const safeRel = normalizeRelPath(relPath);
    const resolved = path.resolve(baseDir, safeRel);
    if (!resolved.startsWith(baseDir + path.sep)) {
      throw new Error(`File path escapes version directory: ${relPath}`);
    }
    return resolved;
  }

  async putVersion(
    storagePrefix: string,
    manifest: VersionManifest,
    files: SkillFilePayload[],
  ): Promise<void> {
    const targetDir = this.resolveSafeDir(storagePrefix);
    const tempDir = `${targetDir}.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const filesDir = path.join(tempDir, 'files');

    await fs.mkdir(filesDir, { recursive: true });
    try {
      await fs.writeFile(
        path.join(tempDir, 'manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf8',
      );

      for (const file of files) {
        const safeRel = normalizeRelPath(file.relPath);
        const dest = this.resolveSafeFile(filesDir, safeRel);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, file.content);

        // Also mirror root SKILL.md at version root for human-readable vault browsing
        if (safeRel === 'SKILL.md') {
          await fs.writeFile(path.join(tempDir, 'SKILL.md'), file.content);
        }
      }

      await fs.rm(targetDir, { recursive: true, force: true });
      await fs.mkdir(path.dirname(targetDir), { recursive: true });
      await fs.rename(tempDir, targetDir);
    } catch (err) {
      await fs.rm(tempDir, { recursive: true, force: true });
      throw err;
    }
  }

  async getFile(storagePrefix: string, relPath: string): Promise<StoredFileObject | null> {
    const safeRel = normalizeRelPath(relPath);
    const baseDir = path.join(this.resolveSafeDir(storagePrefix), 'files');
    const filePath = this.resolveSafeFile(baseDir, safeRel);

    try {
      const buf = await fs.readFile(filePath);
      const content = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const sha256 = await sha256Hex(content);
      return {
        relPath: safeRel,
        content,
        mimeType: detectMimeType(safeRel),
        sha256,
        sizeBytes: content.byteLength,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async getManifest(storagePrefix: string): Promise<VersionManifest | null> {
    const manifestPath = path.join(this.resolveSafeDir(storagePrefix), 'manifest.json');
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      return JSON.parse(raw) as VersionManifest;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async deleteVersion(storagePrefix: string): Promise<void> {
    const targetDir = this.resolveSafeDir(storagePrefix);
    await fs.rm(targetDir, { recursive: true, force: true });
  }
}
