// Dauerhafter Speicher auf dem Gerät (IndexedDB): Datenbank und hochgeladene Dateien
const NAME = 'emca-testversion';
let idb = null;
const oeffnen = () => new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('d');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blockiert'));
});
export async function ladeAlles() {
  try {
    idb = await oeffnen();
    return await new Promise((ok, no) => {
      const dateien = new Map(); let db = null;
      const c = idb.transaction('d').objectStore('d').openCursor();
      c.onsuccess = () => { const k = c.result; if (!k) return ok({ db, dateien }); if (k.key === 'db') db = k.value; else dateien.set(k.key, k.value); k.continue(); };
      c.onerror = () => no(c.error);
    });
  } catch (e) { console.warn('Speicher nicht verfügbar, Daten gelten nur bis zum Schließen', e); idb = null; return { db: null, dateien: new Map() }; }
}
export function speichere(key, wert) {
  if (!idb) return;
  try { const s = idb.transaction('d', 'readwrite').objectStore('d'); if (wert === null) s.delete(key); else s.put(wert, key); } catch (e) { console.warn(e); }
}
export async function leere() {
  if (idb) await new Promise((ok) => { const t = idb.transaction('d', 'readwrite'); t.objectStore('d').clear(); t.oncomplete = ok; t.onerror = ok; });
  idb = null;
}
