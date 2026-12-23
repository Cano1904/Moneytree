// Handy: "Mehr"-Menü mit allen weiteren Bereichen, Darstellung und Abmelden
import { Link } from 'react-router-dom';
import { Field, Seg } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { initials, useApp } from '../App.jsx';
import { useAsk } from '../components/ui.jsx';
import { TEST } from '../testversion.js';
import { MODES } from '../../../shared/groups.js';

const LINKS = [
  ['/projekte', 'folder', 'Alle LVs', 'Laufend und abgeschlossen'],
  ['/boerse', 'layers', 'Auftragsbörse', 'Öffentliche Anfragen übernehmen'],
  ['/auftraege', 'truck', 'Aufträge', 'Bestellungen und Lieferungen', 'orders'],
  ['/wiedervorlagen', 'clock', 'Nachfassen', 'Angebote, die beim Kunden liegen', 'fu'],
  ['/anfragen', 'mail', 'Lieferantenanfragen', 'Wer muss noch Preise schicken?', 'req'],
  ['/lieferanten', 'box', 'Lieferanten', 'Anrufen, Kontakte, Preislisten'],
  ['/auswertung', 'chart', 'Auswertung', 'Trefferquote, Umsatz, Kunden'],
  ['/rechner', 'calc', 'Material-Rechner', 'Pflaster, Terrasse, Schüttgut …'],
  ['/plan', 'ruler', 'Plan ausmessen', 'Foto oder PDF vom Plan, messen, Material'],
  ['/wissen', 'book', 'Produkte & Wissen', 'Alternativen, Erfahrungswerte'],
  ['/preise', 'euro', 'Einkaufspreise', 'Was hat es zuletzt gekostet?'],
  ['/einstellungen', 'settings', 'Einstellungen', 'Firma, Kalkulation, Team'],
];

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export default function More() {
  const { mode, setMode, user, showHochbau, theme, setTheme, onLogout, counts, canEk } = useApp();
  return (
    <div className="page stack">
      <h1>Mehr</h1>
      <div className="card" style={{ padding: 0 }}>
        {LINKS.filter(([to]) => canEk || !['/anfragen', '/preise', '/lieferanten'].includes(to)).map(([to, ico, t, s, c]) => (
          <Link key={to} to={to} className="menuitem"><span className="ico"><Icon name={ico} /></span><span className="grow"><b>{t}</b><div className="muted small">{s}</div></span>{counts[c] ? <span className="badge yellow">{counts[c]}</span> : null}<Icon name="arrow" size={16} className="muted" /></Link>
        ))}
      </div>
      {TEST && <Testhinweis />}
      {!TEST && !isStandalone() && (
        <div className="callout">
          <b>Emca als App aufs iPhone</b>
          <ol className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            <li>Diese Seite in <b>Safari</b> öffnen</li>
            <li>Unten auf <b>Teilen</b> tippen</li>
            <li><b>„Zum Home-Bildschirm“</b> wählen und „Hinzufügen“</li>
          </ol>
        </div>
      )}
      <div className="card stack">
        <div className="row"><span className="avatar">{initials(user.name)}</span><div className="grow"><b>{user.name}</b><div className="muted small">{user.email} · {user.role_label}</div></div>{!TEST && <button className="btn sm" onClick={onLogout}><Icon name="logout" size={16} /> Abmelden</button>}</div>
        {showHochbau && <Field label="Arbeitsmodus"><Seg options={Object.entries(MODES).map(([k, v]) => ({ value: k, label: v.label }))} value={mode} onChange={setMode} /></Field>}
        <Field label="Darstellung"><Seg options={[{ value: 'light', label: 'Hell' }, { value: 'dark', label: 'Dunkel' }]} value={theme} onChange={setTheme} /></Field>
      </div>
    </div>
  );
}

function Testhinweis() {
  const ask = useAsk();
  return (
    <div className="callout">
      <b>Testversion</b>
      <div className="small" style={{ margin: '4px 0 10px' }}>Alles bleibt nur auf diesem Gerät. Anmeldung, Team und KI gibt es erst in der Online-Version.</div>
      <button className="btn sm" onClick={async () => { if (await ask({ title: 'Testdaten zurücksetzen?', text: 'Alle Eingaben auf diesem Gerät werden gelöscht und die Beispiele neu angelegt.', ok: 'Zurücksetzen', danger: true })) globalThis.emcaTest.zuruecksetzen(); }}>Testdaten zurücksetzen</button>
    </div>
  );
}
