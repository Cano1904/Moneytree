// Nachfassen: Angebote, die beim Kunden liegen – anrufen und Ergebnis mit einem Klick festhalten
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Badge, Empty, useAction, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { FOLLOWUP_RESULTS } from '../../../shared/status.js';
import { fmtDate, fmtEUR } from '../../../shared/format.js';
import { useApp } from '../App.jsx';
import LostDialog from '../components/LostDialog.jsx';

export default function FollowUps() {
  const [scope, setScope] = useState('open');
  const { data, reload } = useLoad(`/followups?scope=${scope}`, [scope]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="page">
      <div className="head"><h1>Nachfassen</h1></div>
      <div className="row" style={{ marginBottom: 12 }}>{[['open', 'Offen'], ['done', 'Erledigt']].map(([v, l]) => <button key={v} className={`pill ${scope === v ? 'on' : ''}`} onClick={() => setScope(v)}>{l}</button>)}</div>
      {data?.length ? <div className="grid g2">{data.map((f) => <Item key={f.id} f={f} today={today} reload={reload} />)}</div>
        : <div className="card"><Empty>{!data ? 'Lade …' : scope === 'open' ? 'Zurzeit ist nichts nachzufassen. Sobald Sie ein Angebot senden, erinnert Emca Sie hier.' : 'Noch nichts erledigt.'}</Empty></div>}
    </div>
  );
}

function Item({ f, today, reload }) {
  const [note, setNote] = useState('');
  const [later, setLater] = useState(false);
  const [lost, setLost] = useState(false);
  const nav = useNavigate();
  const [date, setDate] = useState(() => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const [run, busy] = useAction();
  const { refreshCounts } = useApp();
  const phone = f.contact_phone || f.customer_phone;
  const done = async (result, extra = {}) => { const r = await run(() => api.patch(`/followups/${f.id}`, { result, note: note || undefined, due_date: result === 'erneut' ? date : undefined, ...extra }), FOLLOWUP_RESULTS.find((x) => x.id === result).label); if (r) { setLost(false); refreshCounts?.(); if (result === 'auftrag') nav(`/projekte/${f.project_id}?tab=auftrag`); else reload(); } };
  return (
    <div className="card stack">
      <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div><Link to={`/projekte/${f.project_id}?tab=angebot`}><b>{f.project_name}</b></Link><div className="muted small">{f.customer_name}{f.offer_number ? ` · Angebot ${f.offer_number}` : ''}</div></div>
        {f.status === 'offen' ? <Badge color={f.due_date < today ? 'red' : f.due_date === today ? 'yellow' : 'gray'}>{f.due_date === today ? 'heute' : `${f.due_date < today ? 'seit ' : ''}${fmtDate(f.due_date)}`}</Badge> : <Badge color={f.result === 'auftrag' ? 'green' : 'gray'}>{FOLLOWUP_RESULTS.find((r) => r.id === f.result)?.label || 'erledigt'}</Badge>}
      </div>
      {f.total_net ? <div className="offersum">{fmtEUR(f.total_net)} <span className="muted">netto</span></div> : null}
      {f.note && f.status !== 'offen' && <div className="muted">{f.note}</div>}
      {f.status === 'offen' && <>
        {phone && <a className="btn callbtn" href={`tel:${phone}`}><Icon name="phone" size={16} /> {f.contact_name ? `${f.contact_name} · ` : ''}{phone}</a>}
        <input placeholder="Notiz zum Gespräch (optional)" aria-label="Notiz zum Gespräch" value={note} onChange={(e) => setNote(e.target.value)} />
        {later ? <div className="row"><span>Erinnern am</span><input type="date" style={{ width: 170 }} min={today} value={date} onChange={(e) => setDate(e.target.value)} /><button className="btn primary" disabled={busy || !date} onClick={() => done('erneut')}>Erinnern</button><button className="btn ghost" onClick={() => setLater(false)}>Abbrechen</button></div>
          : <div className="row"><button className="btn success" disabled={busy} onClick={() => done('auftrag')}><Icon name="check" size={16} /> Auftrag</button><button className="btn" disabled={busy} onClick={() => setLater(true)}><Icon name="clock" size={16} /> Später erinnern</button><button className="btn danger" disabled={busy} onClick={() => setLost(true)}><Icon name="x" size={16} /> Verloren</button></div>}
      </>}
      {lost && <LostDialog name={f.project_name} busy={busy} initialNote={note} onClose={() => setLost(false)} onSave={(x) => done('verloren', { lost_reason: x.lost_reason, note: x.note || undefined })} />}
    </div>
  );
}
