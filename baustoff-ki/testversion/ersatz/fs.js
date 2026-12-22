// Dateiablage im Arbeitsspeicher, gesichert in IndexedDB
import { speichere } from '../speicher.js';
let F = new Map();
export const fuelleDateien = (m) => { F = m; };
const set = (p, d) => { const b = typeof d === 'string' ? Buffer.from(d, 'utf8') : Buffer.from(d); F.set(p, b); speichere(p, new Uint8Array(b)); };
export default {
  existsSync: (p) => F.has(p),
  mkdirSync: () => {},
  readFileSync: (p) => { if (!F.has(p)) throw new Error('Datei nicht gefunden'); return Buffer.from(F.get(p)); },
  writeFileSync: set,
  unlinkSync: (p) => { F.delete(p); speichere(p, null); },
  createWriteStream: (p) => {
    const teile = []; const h = {};
    const s = {
      writable: true,
      on: (n, f) => { (h[n] ||= []).push(f); return s; }, once: (n, f) => s.on(n, f),
      removeListener: () => s, listenerCount: (n) => (h[n] || []).length, listeners: (n) => h[n] || [], prependListener: (n, f) => s.on(n, f),
      emit: (n, ...a) => { (h[n] || []).forEach((f) => f(...a)); return true; },
      write: (c) => { teile.push(Buffer.from(c)); return true; },
      end: (c) => { if (c) teile.push(Buffer.from(c)); set(p, Buffer.concat(teile)); s.emit('finish'); },
    };
    return s;
  },
};
