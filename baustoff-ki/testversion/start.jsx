// Start der Testversion: Speicher laden → Server-Logik im Browser starten → Oberfläche anzeigen
import './global.js';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import * as pdfjs from 'pdfjs-dist';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'; // läuft im Hauptthread, kein eigener Worker nötig
import initSqlJs from 'sql.js/dist/sql-asm-memory-growth.js';
import { ladeAlles } from './speicher.js';
import { fuelleDateien } from './ersatz/fs.js';
import { starteSqlite } from './ersatz/sqlite.js';
import { installiereNetz, setzeRolle } from './netz.js';
import { installiereAnzeige } from './anzeige.js';

const text = (t) => { const el = document.getElementById('startText'); if (el) el.textContent = t; };
const ORT = 'emca-test-ort';

function MerkeOrt() {
  const l = useLocation();
  useEffect(() => { try { sessionStorage.setItem(ORT, l.pathname + l.search); } catch { /* */ } }, [l]);
  return null;
}

const ROLLEN = [['buero', 'Büro'], ['aussen', 'Außendienst'], ['kunde', 'Kunde']];
const merkeRolle = (r) => { try { sessionStorage.setItem('emca-test-rolle', r); } catch { /* */ } };

/** Meldet die gewünschte Rolle an und legt den Benutzer beim ersten Mal an. */
async function anmelden(ruf, rolle) {
  const post = async (u, b) => { const r = await ruf(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error((await r.json()).error); return r.json(); };
  setzeRolle(rolle);
  if ((await (await ruf('/api/auth/status')).json()).user) return;
  const password = crypto.randomUUID();
  const email = (n) => `${n}-${password.slice(0, 6)}@emca.example`;
  if (rolle === 'buero') {
    await post('/api/auth/register', { name: 'Test Nutzer', email: 'test@emca.example', password });
    text('Beispieldaten werden angelegt …');
    await post('/api/demo', {});
  } else if (rolle === 'aussen') {
    setzeRolle('buero');
    const { registration_code: code } = await (await ruf('/api/settings')).json();
    setzeRolle('aussen');
    await post('/api/auth/register', { name: 'Test Außendienst', email: email('unterwegs'), password, role: 'aussendienst', code });
  } else await post('/api/auth/register-customer', { name: 'Test Kunde', company: 'Test Gartenbau', email: email('kunde'), password });
}

function Testversion({ ruf, App, Rahmen, rolle: anfang, ort }) {
  const [z, setZ] = useState({ rolle: anfang, ort, n: 0 });
  const [laedt, setLaedt] = useState(false);
  const wechsle = async (r) => {
    if (r === z.rolle || laedt) return;
    setLaedt(true);
    try { await anmelden(ruf, r); merkeRolle(r); setZ({ rolle: r, ort: '/', n: z.n + 1 }); } catch (e) { console.error(e); setzeRolle(z.rolle); }
    setLaedt(false);
  };
  return (
    <>
      <div className="testrollen" role="group" aria-label="Ansicht wählen"><span>Ansicht</span>{ROLLEN.map(([r, l]) => <button key={r} type="button" aria-pressed={z.rolle === r} onClick={() => wechsle(r)}>{l}</button>)}</div>
      <MemoryRouter key={z.n} initialEntries={[z.ort]}><MerkeOrt /><Rahmen><App /></Rahmen></MemoryRouter>
    </>
  );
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
  // Automatisch angemeldet: In der Testversion gibt es nur die drei Testbenutzer auf diesem Gerät
  let rolle = 'buero';
  try { rolle = sessionStorage.getItem('emca-test-rolle') || 'buero'; } catch { /* */ }
  await anmelden(ruf, 'buero');
  if (rolle !== 'buero') await anmelden(ruf, rolle);
  const [{ default: App }, { DialogProvider, ToastProvider }] = await Promise.all([import('../client/src/App.jsx'), import('../client/src/components/ui.jsx'), import('../client/src/styles.css').then(() => import('../client/src/portal/portal.css'))]);
  const Rahmen = ({ children }) => <ToastProvider><DialogProvider>{children}</DialogProvider></ToastProvider>;
  let ort = '/';
  try { ort = sessionStorage.getItem(ORT) || '/'; } catch { /* */ }
  createRoot(document.getElementById('root')).render(
    <StrictMode><Testversion ruf={ruf} App={App} Rahmen={Rahmen} rolle={rolle} ort={ort} /></StrictMode>,
  );
}
start().catch((e) => { console.error(e); text(`Emca konnte nicht starten: ${e.message}`); });
