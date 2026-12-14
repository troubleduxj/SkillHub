import { describe, expect, it } from 'vitest';
import {
  generateApiKey,
  hashPassword,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../utils/crypto.js';

describe('Web Crypto utilities (Workers + Node 24 compatible)', () => {
  it('hashes and verifies passwords with PBKDF2-SHA256', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash.startsWith('pbkdf2_sha256$100000$')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', hash)).toBe(false);
  });

  it('signs and verifies HS256 JWT tokens and rejects tampering', async () => {
    const secret = 'test-secret-key-at-least-32-chars-long';
    const token = await signJwt({ sub: 'usr_123', username: 'alice', role: 'reviewer' }, secret, 60);
    const verified = await verifyJwt(token, secret);
    expect(verified?.sub).toBe('usr_123');
    expect(verified?.role).toBe('reviewer');

    const badSecret = await verifyJwt(token, 'different-secret-key-at-least-32-chars');
    expect(badSecret).toBeNull();

    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(await verifyJwt(tampered, secret)).toBeNull();
  });

  it('generates prefixed API keys with matching SHA-256 hash', async () => {
    const key = await generateApiKey();
    expect(key.plaintext.startsWith('skh_live_')).toBe(true);
    expect(key.prefix).toBe(key.plaintext.slice(0, 16));
    expect(await sha256Hex(key.plaintext)).toBe(key.hash);
  });
});
