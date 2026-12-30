import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const FORMAT = /^bbk_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

const hash = (secret: string) => createHash('sha256').update(secret, 'utf8').digest('hex');

/** `key` aparece uma vez para quem criou; no banco fica só o hash. O segredo tem 256 bits, então SHA-256 basta. */
export function newKey(): { id: string; key: string; secretHash: string } {
  const id = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('base64url');
  return { id, key: `bbk_${id}_${secret}`, secretHash: hash(secret) };
}

export function parseKey(authorization: string | null): { id: string; secret: string } | null {
  const match = FORMAT.exec(/^Bearer (.+)$/i.exec(authorization ?? '')?.[1].trim() ?? '');
  return match && { id: match[1], secret: match[2] };
}

export function secretMatches(secret: string, storedHash: string): boolean {
  const a = Buffer.from(hash(secret));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}
