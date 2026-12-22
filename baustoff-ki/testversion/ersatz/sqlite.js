// node:sqlite-Schnittstelle auf Basis von sql.js (SQLite im Browser)
import { speichere } from '../speicher.js';
let SQL, daten;
export const starteSqlite = (sql, db) => { SQL = sql; daten = db; };
const PRAGMA = 'PRAGMA foreign_keys = ON;';
export class DatabaseSync {
  constructor() {
    this.d = new SQL.Database(daten ? new Uint8Array(daten) : undefined);
    this.tx = false;
    addEventListener('visibilitychange', () => { if (document.hidden) this.sichern(); });
    addEventListener('pagehide', () => this.sichern());
  }
  exec(sql) {
    this.d.exec(sql.replace(/PRAGMA journal_mode[^;]*;|PRAGMA busy_timeout[^;]*;/g, ''));
    if (/^BEGIN/.test(sql)) this.tx = true; else if (/^(COMMIT|ROLLBACK)/.test(sql)) this.tx = false;
    this.geaendert();
  }
  geaendert() { this.offen = true; clearTimeout(this.t); this.t = setTimeout(() => this.sichern(), 400); }
  sichern() {
    if (!this.offen || this.tx) return;
    clearTimeout(this.t); this.offen = false;
    speichere('db', this.d.export());
    this.d.exec(PRAGMA); // export() öffnet die Datenbank neu und setzt PRAGMAs zurück
  }
  prepare(sql) {
    const mit = (p, f) => {
      if (p.some((x) => x === undefined)) throw new Error('Ungültiger Wert (undefined) für die Datenbank');
      const s = this.d.prepare(sql);
      try { if (p.length) s.bind(p); return f(s); } finally { s.free(); }
    };
    return {
      all: (...p) => mit(p, (s) => { const r = []; while (s.step()) r.push(s.getAsObject()); return r; }),
      get: (...p) => mit(p, (s) => (s.step() ? s.getAsObject() : undefined)),
      run: (...p) => { const changes = mit(p, (s) => { s.step(); return this.d.getRowsModified(); }); const lastInsertRowid = this.d.exec('SELECT last_insert_rowid()')[0].values[0][0]; this.geaendert(); return { changes, lastInsertRowid }; },
    };
  }
}
