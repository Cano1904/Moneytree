import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Dot, Empty, useLoad } from '../components/ui.jsx';
import ProjectPicker from '../components/ProjectPicker.jsx';
import NewLv from '../components/NewLv.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../App.jsx';
import { PROJECT_STATUS, statusLabel, requestStatusLabel } from '../../../shared/status.js';
import { fmtEUR, fmtDate } from '../../../shared/format.js';

const days = (d) => `${Math.floor(d)} ${Math.floor(d) === 1 ? 'Tag' : 'Tage'}`;

export default function Dashboard() {
  const { data, reload } = useLoad('/dashboard');
  const { user } = useApp();
  const nav = useNavigate();
  const [picker, setPicker] = useState(null);
  const [newLv, setNewLv] = useState(false);
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const tiles = [
    ['users', 'Kunden', 'LVs & Umsatz je Kunde', () => nav('/kunden')],
    ['mail', 'Lieferantenanfragen', 'Welche Preise fehlen?', () => nav('/anfragen')],
    ['ruler', 'Plan analysieren', 'Maße & Materialliste', () => setPicker({ title: 'Plan analysieren – Projekt wählen', go: (p) => `/projekte/${p.id}?tab=plaene&upload=1` })],
    ['calc', 'Material-Rechner', 'Pflaster, Terrasse, Schüttgut …', () => nav('/rechner')],
  ];
  if (!data) return <div className="page muted">Lade …</div>;
  const empty = !Object.keys(data.statusCounts).length;
  const running = Object.entries(data.statusCounts).filter(([k]) => !['auftrag', 'verloren'].includes(k)).reduce((s, [, n]) => s + n, 0);
  return (
    <div className="page">
      <div className="hero" style={{ backgroundImage: 'url(/img/dashboard-yard.jpg)' }}>
        <div className="hero-inner">
          <div>
            <h1>{greet}, {user.name.split(' ')[0]}</h1>
            <p>Vom LV zum fertigen Angebot: hochladen, Preise eintragen, Angebot als PDF – alles nach Kunden sortiert.</p>
          </div>
          <div className="row">
            <button className="btn" onClick={() => nav('/kunden')}><Icon name="users" /> Kunden</button>
            <button className="btn primary" onClick={() => setNewLv(true)}><Icon name="plus" /> Neues LV hochladen</button>
          </div>
        </div>
      </div>
      <div className="tiles">
        {tiles.map(([ic, t, s, fn]) => <button key={t} className="tile" onClick={fn}><span className="ti"><Icon name={ic} size={20} /></span><span><b>{t}</b><small>{s}</small></span></button>)}
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card kpi"><div className="kpi-ico"><Icon name="layers" /></div><div className="l">Laufende LVs</div><div className="v">{running}</div></div>
        <div className="card kpi"><div className="kpi-ico amber"><Icon name="trend" /></div><div className="l">Offene Angebote</div><div className="v">{fmtEUR(data.openOffers.value)}</div><div className="muted small">{data.openOffers.n} Angebote versendet</div></div>
        <div className="card kpi"><div className="kpi-ico blue"><Icon name="clock" /></div><div className="l">Heute nachfassen</div><div className="v">{data.followups.today.length + data.followups.overdue.length}</div><div className="muted small">{data.followups.overdue.length} überfällig</div></div>
        <div className="card kpi"><div className="kpi-ico"><Icon name="check" /></div><div className="l">Aufträge (90 Tage)</div><div className="v">{data.won}</div><div className="muted small">{data.lost} verloren</div></div>
      </div>
      {empty && <div className="callout" style={{ marginBottom: 14 }}>Noch keine LVs. Starten Sie mit <b>Neues LV hochladen</b> – oder laden Sie unter <Link to="/einstellungen">Einstellungen</Link> die Demo-Daten zum Ausprobieren.</div>}
      <div className="card">
        <div className="sechead"><h2>Pipeline</h2><span className="muted small">Wo stehen die LVs gerade?</span></div>
        <div className="pipeline">
          {PROJECT_STATUS.map((s) => <Link key={s.id} to={`/projekte?status=${s.id}`}><div className="n">{data.statusCounts[s.id] || 0}</div><div className="s"><Dot color={s.color} /> {s.label}</div></Link>)}
        </div>
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <div className="sechead"><h2>Hier hängt Arbeit</h2><span className="muted small">länger als üblich im selben Status</span></div>
          {data.stuck.length ? <div className="list">{data.stuck.map((p) => (
            <div key={p.id} className="row between"><div><Link to={`/projekte/${p.id}`}><b>{p.name}</b></Link><div className="muted small">{p.customer_name} · seit {days(p.days_in_status)} in „{statusLabel(p.status)}“{p.missing_prices ? ` · ${p.missing_prices} Preise fehlen` : ''}</div></div><Badge color="red">{days(p.days_in_status)}</Badge></div>
          ))}</div> : <Empty>Nichts blockiert – alles im Fluss.</Empty>}
        </div>
        <div className="card">
          <div className="sechead"><h2>Nachfassen</h2><Link className="arrowlink" to="/wiedervorlagen">Alle <Icon name="arrow" size={14} /></Link></div>
          <div className="row" style={{ marginBottom: 8 }}><Badge color="red">{data.followups.overdue.length} überfällig</Badge><Badge color="yellow">{data.followups.today.length} heute</Badge><Badge color="green">{data.followups.done} erledigt (30 T.)</Badge></div>
          {[...data.followups.overdue, ...data.followups.today].length ? <div className="list">{[...data.followups.overdue, ...data.followups.today].map((f) => (
            <div key={f.id} className="row between"><div><Link to={`/projekte/${f.project_id}`}><b>{f.project_name}</b></Link><div className="muted small">{f.customer_name} · {f.note} {f.contact_phone || f.customer_phone ? `· ☎ ${f.contact_phone || f.customer_phone}` : ''}</div></div><Badge color={f.due_date < new Date().toISOString().slice(0, 10) ? 'red' : 'yellow'}>{fmtDate(f.due_date)}</Badge></div>
          ))}</div> : <Empty>Keine fälligen Wiedervorlagen.</Empty>}
        </div>
        <div className="card">
          <div className="sechead"><h2>Offene Lieferantenanfragen</h2><Link className="arrowlink" to="/anfragen">Alle <Icon name="arrow" size={14} /></Link></div>
          {data.openRequests.length ? <table className="t"><thead><tr><th>Lieferant</th><th>Projekt</th><th>Status</th><th className="num">fehlt</th><th className="num">Alter</th></tr></thead><tbody>
            {data.openRequests.slice(0, 12).map((r) => <tr key={r.id} className="click" onClick={() => nav(`/projekte/${r.project_id}?tab=anfragen`)}><td>{r.supplier_name}{r.supplier_phone ? <div className="muted small">☎ {r.supplier_phone}</div> : null}</td><td>{r.project_name}</td><td><Badge color={r.status === 'rueckfrage' ? 'red' : r.status === 'vorbereitet' ? 'blue' : 'yellow'}>{requestStatusLabel(r.status)}</Badge></td><td className="num">{r.missing}</td><td className="num">{days(r.age_days)}</td></tr>)}
          </tbody></table> : <Empty>Keine offenen Anfragen.</Empty>}
        </div>
        <div className="card">
          <div className="sechead"><h2>Fehlende Preise</h2><Link className="arrowlink" to="/projekte">Alle LVs <Icon name="arrow" size={14} /></Link></div>
          {data.missingPrices.length ? <div className="list">{data.missingPrices.map((p) => (
            <div key={p.id} className="row between"><Link to={`/projekte/${p.id}?tab=lv`}>{p.name}</Link><Badge color="yellow">{p.missing_prices} / {p.positions} Preise fehlen</Badge></div>
          ))}</div> : <Empty>Alle Preise vollständig.</Empty>}
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="sechead"><h2>Zuletzt bearbeitet</h2><button className="btn sm ghost" onClick={reload}>Aktualisieren</button></div>
        <table className="t"><thead><tr><th>Projekt</th><th>Kunde</th><th>Modus</th><th>Status</th><th className="num">Preise</th></tr></thead><tbody>
          {data.recent.map((p) => <tr key={p.id} className="click" onClick={() => nav(`/projekte/${p.id}`)}><td><b>{p.name}</b><div className="muted small">{p.number}</div></td><td>{p.customer_name}</td><td>{p.mode === 'hochbau' ? 'Hochbau' : 'GaLa'}</td><td><Badge color={PROJECT_STATUS.find((s) => s.id === p.status)?.color}>{statusLabel(p.status)}</Badge></td><td className="num">{p.positions ? `${p.positions - p.missing_prices}/${p.positions}` : '–'}</td></tr>)}
        </tbody></table>
      </div>
      {newLv && <NewLv onClose={() => setNewLv(false)} />}
      {picker && <ProjectPicker title={picker.title} onClose={() => setPicker(null)} onPick={(p) => nav(picker.go(p))} />}
    </div>
  );
}
