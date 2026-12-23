import { sha256 } from '@noble/hashes/sha2.js';
import { scrypt } from '@noble/hashes/scrypt.js';
const bytes = (d) => (typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d));
const randomBytes = (n) => { const b = Buffer.alloc(n); globalThis.crypto.getRandomValues(b); const t = b.toString.bind(b); b.toString = (e) => (e === 'base64url' ? t('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : t(e)); return b; };
export default {
  createHash: () => { const h = sha256.create(); const o = { update: (d) => { h.update(bytes(d)); return o; }, digest: (e) => { const b = Buffer.from(h.digest()); return e ? b.toString(e) : b; } }; return o; },
  randomBytes,
  randomInt: (max) => { const g = Math.floor(2 ** 32 / max) * max; let x; do { [x] = globalThis.crypto.getRandomValues(new Uint32Array(1)); } while (x >= g); return x % max; },
  randomUUID: () => globalThis.crypto.randomUUID(),
  scryptSync: (pw, salt, len) => Buffer.from(scrypt(bytes(pw), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: len })),
  timingSafeEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
};
