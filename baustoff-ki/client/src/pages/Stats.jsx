// Auswertung: Wie viele Angebote werden zu Aufträgen, woran scheitert es, welche Kunden lohnen?
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, useAction, useLoad } from '../components/ui.jsx';
import LostDialog from '../components/LostDialog.jsx';
import { lostLabel } from '../../../shared/order.js';

const iso = (d) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const ago = (days) => iso(new Date(Date.now() - days * 864e5));
const RANGES = [['90', '90 Tage', () => ago(90)], ['365', '12 Monate', () => ago(365)], ['jahr', 'Dieses Jahr', () => `${new Date().getFullYear()}-01-01`], ['alles', 'Alles', () => '']];
const euro = (v) => `${Math.round(v || 0).toLocaleString('de-DE')} €`;
const compact = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.` : v >= 1e4 ? `${Math.round(v / 1e3)} Tsd.` : Math.round(v).toLocaleString('de-DE'));
const monthName = (m, long) => new Date(`${m}-15T12:00`).toLocaleDateString('de-DE', long ? { month: 'long', year: 'numeric' } : { month: 'short' }).replace('.', '');

/** Monate ohne Auftrag als leere Spalte zeigen, sonst stimmt die Zeitachse nicht. */
function fill(months) {
  if (!months.length) return [];
  const by = Object.fromEntries(months.map((m) => [m.month, m]));
  const out = []; const end = iso(new Date()).slice(0, 7);
  const start = new Date(`${months[0].month}-15T12:00`);
  for (let d = start; iso(d).slice(0, 7) <= end; d.setMonth(d.getMonth() + 1)) { const m = iso(d).slice(0, 7); out.push(by[m] || { month: m, won: 0, lost: 0, revenue: 0 }); }
  while (out.length < 6) { const d = new Date(`${out[0].month}-15T12:00`); d.setMonth(d.getMonth() - 1); out.unshift({ month: iso(d).slice(0, 7), won: 0, lost: 0, revenue: 0 }); }
  return out.slice(-12);
}
const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= max) || max; };

function Months({ data }) {
  const [on, setOn] = useState(null);
  const top = nice(Math.max(...data.map((m) => m.revenue), 1));
  const best = data.reduce((a, m, i) => (m.revenue > data[a].revenue ? i : a), 0);
  return (
    <div className="colchart" onMouseLeave={() => setOn(null)}>
      <div className="axis" aria-hidden="true"><span>{compact(top)} €</span><span>{compact(top / 2)} €</span><span>0 €</span></div>
      <div className="cols">
        {data.map((m, i) => (
          <button key={m.month} type="button" className={on === i ? 'on' : ''} aria-label={`${monthName(m.month, true)}: ${euro(m.revenue)} aus ${m.won} Aufträgen`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)}>
            <span className="colbox">{i === best && m.revenue > 0 && on === null && <em style={{ bottom: `${(m.revenue / top) * 100}%` }}>{compact(m.revenue)} €</em>}<i style={{ height: `${(m.revenue / top) * 100}%` }} /></span><small>{monthName(m.month)}</small>
          </button>
        ))}
        {on !== null && <div className="charttip" role="status" style={{ left: `${Math.min(Math.max(((on + 0.5) / data.length) * 100, 14), 86)}%` }}><b>{euro(data[on].revenue)}</b><span>{monthName(data[on].month, true)}</span><span>{data[on].won} gewonnen, {data[on].lost} verloren</span></div>}
      </div>
    </div>
  );
}

export default function Stats() {
  const [range, setRange] = useState('365');
  const from = RANGES.find((r) => r[0] === range)[2]();
  const { data: s, reload } = useLoad(`/stats${from ? `?from=${from}` : ''}`, [range]);
  const [ask, setAsk] = useState(null);
  const [all, setAll] = useState(false);
  const [run, busy] = useAction();
  if (!s) return <div className="page muted">Lade …</div>;
  const decided = s.won.n + s.lost.n;
  const months = fill(s.months);
  const most = Math.max(...s.reasons.map((r) => r.n), 1);
  const profit = s.won.profit !== undefined;
  return (
    <div className="page">
      <div className="head"><h1>Auswertung</h1></div>
      <div className="row scrollx" style={{ marginBottom: 14 }}>{RANGES.map(([v, l]) => <button key={v} className={`pill ${range === v ? 'on' : ''}`} onClick={() => setRange(v)}>{l}</button>)}</div>
      <div className="phases">
        <div><b>{s.rate === null ? '–' : `${s.rate} %`}</b><span>{decided ? `gewonnen (${s.won.n} von ${decided} entschiedenen)` : 'Angebote gewonnen'}</span></div>
        <div><b>{euro(s.won.value)}</b><span>Umsatz aus {s.won.n} {s.won.n === 1 ? 'Auftrag' : 'Aufträgen'}</span></div>
        {profit && <div><b>{euro(s.won.profit)}</b><span>Rohertrag laut Kalkulation</span></div>}
        <div><b>{euro(s.open.value)}</b><span>{s.open.n} {s.open.n === 1 ? 'Angebot' : 'Angebote'} noch offen</span></div>
      </div>
      {!decided && <div className="card"><Empty>In diesem Zeitraum ist noch kein Angebot entschieden.<br />Sobald Sie „Auftrag“ oder „Verloren“ eintragen, rechnet Emca hier mit.</Empty></div>}
      {s.missing.length > 0 && <div className="card" style={{ padding: 0 }}><div className="listhead"><h2>Woran lag es?</h2><span className="muted small">Grund fehlt noch</span></div>{s.missing.map((p) => <button key={p.id} type="button" className="todo" onClick={() => setAsk(p)}><span className="grow"><b>{p.name}</b><span className="muted small">{p.customer_name || 'ohne Kunde'} · {euro(p.net)}</span></span><span className="todo-step"><b>Grund eintragen</b></span></button>)}</div>}
      {decided > 0 && <div className="grid g2 statgrid">
        <div className="card"><h2>Umsatz je Monat</h2>{s.won.n ? <><Months data={months} /><details className="small"><summary>Als Tabelle</summary><table className="t"><thead><tr><th>Monat</th><th className="num">Umsatz</th><th className="num">Gewonnen</th><th className="num">Verloren</th></tr></thead><tbody>{months.map((m) => <tr key={m.month}><td>{monthName(m.month, true)}</td><td className="num">{euro(m.revenue)}</td><td className="num">{m.won}</td><td className="num">{m.lost}</td></tr>)}</tbody></table></details></> : <Empty>Noch kein Auftrag in diesem Zeitraum.</Empty>}</div>
        <div className="card"><h2>Warum Angebote verloren gehen</h2>{s.lost.n ? <div className="hbars">{s.reasons.map((r) => <div key={r.id} title={`${r.n} × ${lostLabel(r.id)}, ${euro(r.value)}`}><span>{lostLabel(r.id)}</span><span className="track"><i style={{ width: `${(r.n / most) * 100}%` }} /><b>{r.n}</b></span><small className="muted">{euro(r.value)}</small></div>)}</div> : <Empty>Nichts verloren.</Empty>}</div>
      </div>}
      {s.customers.length > 0 && <div className="card" style={{ padding: 0 }}>
        <div className="listhead"><h2>Welche Kunden lohnen?</h2></div>
        <div className="scrollbox"><table className="t"><thead><tr><th>Kunde</th><th className="num">Umsatz</th>{profit && <th className="num">Rohertrag</th>}<th className="num">Gewonnen</th><th className="num hide-mobile">Angebote</th></tr></thead>
          <tbody>{(all ? s.customers : s.customers.slice(0, 10)).map((c) => <tr key={c.id ?? 'x'}><td>{c.id ? <Link to={`/kunden/${c.id}`}>{c.name}</Link> : c.name}</td><td className="num"><b>{euro(c.revenue)}</b></td>{profit && <td className="num">{euro(c.profit)}</td>}<td className="num">{c.rate === null ? 'offen' : `${c.rate} %`}</td><td className="num hide-mobile">{c.offers}</td></tr>)}</tbody></table></div>
        {!all && s.customers.length > 10 && <button className="btn ghost morebtn" onClick={() => setAll(true)}>{s.customers.length - 10} weitere anzeigen</button>}
      </div>}
      <p className="muted small">Gezählt wird je LV das zuletzt gesendete Angebot, netto.{profit ? ' Der Rohertrag ist die kalkulierte Marge, nicht das abgerechnete Ergebnis.' : ''}</p>
      {ask && <LostDialog name={ask.name} busy={busy} onClose={() => setAsk(null)} onSave={async (x) => { if (await run(() => api.patch(`/projects/${ask.id}`, { lost_reason: x.lost_reason, lost_note: x.note }), 'Gespeichert')) { setAsk(null); reload(); } }} />}
    </div>
  );
}
