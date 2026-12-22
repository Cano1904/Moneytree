// Start der Testversion: Speicher laden → Server-Logik im Browser starten → Oberfläche anzeigen
import './global.js';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import * as pdfjs from 'pdfjs-dist';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'; // läuft im Hauptthread, kein eigener Worker nötig
import initSqlJs from 'sql.js/dist/sql-asm-memory-growth.js';
import { ladeAlles } from './speicher.js';
import { fuelleDateien } from './ersatz/fs.js';
import { starteSqlite } from './ersatz/sqlite.js';
import { installiereNetz } from './netz.js';
import { installiereAnzeige } from './anzeige.js';

const text = (t) => { const el = document.getElementById('startText'); if (el) el.textContent = t; };
const ORT = 'emca-test-ort';

function MerkeOrt() {
  const l = useLocation();
  useEffect(() => { try { sessionStorage.setItem(ORT, l.pathname + l.search); } catch { /* */ } }, [l]);
  return null;
}

async function start() {
  const { db, dateien } = await ladeAlles();
  fuelleDateien(dateien);
  starteSqlite(await initSqlJs(), db);
  const fs = (await import('./ersatz/fs.js')).default;
  if (!fs.existsSync('/app/samples/Beispiel-Lieferantenangebot.pdf')) await import('../scripts/make-samples.js');
  const { app } = await import('../server/index.js');
  const ruf = installiereNetz(app);
  installiereAnzeige(pdfjs);
  // Automatisch angemeldet: In der Testversion gibt es nur diesen einen Benutzer auf diesem Gerät
  const st = await (await ruf('/api/auth/status')).json();
  if (!st.user) {
    const post = (u, b) => ruf(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const r = await post('/api/auth/register', { name: 'Test Nutzer', email: 'test@emca.example', password: crypto.randomUUID() });
    if (!r.ok) throw new Error((await r.json()).error);
    text('Beispieldaten werden angelegt …');
    await post('/api/demo', {});
  }
  const [{ default: App }, { DialogProvider, ToastProvider }] = await Promise.all([import('../client/src/App.jsx'), import('../client/src/components/ui.jsx'), import('../client/src/styles.css')]);
  let ort = '/';
  try { ort = sessionStorage.getItem(ORT) || '/'; } catch { /* */ }
  createRoot(document.getElementById('root')).render(
    <StrictMode><MemoryRouter initialEntries={[ort]}><MerkeOrt /><ToastProvider><DialogProvider><App /></DialogProvider></ToastProvider></MemoryRouter></StrictMode>,
  );
}
start().catch((e) => { console.error(e); text(`Emca konnte nicht starten: ${e.message}`); });
