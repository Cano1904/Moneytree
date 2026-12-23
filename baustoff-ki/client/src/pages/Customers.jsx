// Kundenübersicht: jeder Kunde mit laufenden/abgeschlossenen LVs und Umsatz
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Field, Modal, Seg, useAction, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../App.jsx';
import { fmtEUR } from '../../../shared/format.js';

export const custInitials = (n = '') => n.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-ZÄÖÜa-zäöü]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

export default function Customers() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('umsatz');
  const { data, reload } = useLoad(`/customers?q=${encodeURIComponent(q)}&sort=${sort}`, [q, sort]);
  const [create, setCreate] = useState(false);
  const { openNewLv } = useApp();
  useEffect(() => { if (sp.get('neu') === '1') { setSp({}, { replace: true }); openNewLv(); } }, [sp, setSp, openNewLv]);
  const sum = (k) => (data || []).reduce((s, c) => s + c.stats[k], 0);
  return (
    <div className="page">
      <div className="head">
        <h1>Kunden</h1>
        <div className="row">
          <button className="btn primary" onClick={() => setCreate(true)}><Icon name="plus" /> Neuer Kunde</button>
        </div>
      </div>
      {data?.length > 0 && !q && <div className="phases three">
        <div><b>{sum('running')}</b><span>laufende LVs</span></div>
        <div><b>{fmtEUR(sum('pipeline'))}</b><span>möglicher Umsatz</span></div>
        <div><b>{fmtEUR(sum('revenue'))}</b><span>Umsatz aus Aufträgen</span></div>
      </div>}
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="search grow" style={{ position: 'relative', maxWidth: 420 }}><Icon name="search" className="search-ico" /><input style={{ paddingLeft: 40 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kunde, Ansprechpartner oder E-Mail" /></div>
        <Seg options={[{ value: 'umsatz', label: 'nach Umsatz' }, { value: 'name', label: 'A–Z' }]} value={sort} onChange={setSort} />
      </div>
      {data?.length ? (
        <div className="cust-grid">
          {data.map((c) => (
            <Link key={c.id} to={`/kunden/${c.id}`} className="card cust">
              <div className="cust-head">
                <span className="cust-logo">{custInitials(c.name)}</span>
                <div className="grow"><b style={{ fontSize: 15 }}>{c.name}</b><div className="muted small">{[c.contact, c.phone].filter(Boolean).join(' · ') || 'kein Ansprechpartner hinterlegt'}</div></div>
                <Icon name="arrow" className="muted" />
              </div>
              <div className="cust-stats">
                <div><b>{c.stats.running}</b><small>{c.stats.running === 1 ? 'LV läuft' : 'LVs laufen'}</small></div>
                <div><b>{fmtEUR(c.stats.pipeline)}</b><small>möglich</small></div>
                <div><b style={{ color: 'var(--green)' }}>{fmtEUR(c.stats.revenue)}</b><small>{c.stats.won} {c.stats.won === 1 ? 'Auftrag' : 'Aufträge'}</small></div>
              </div>
            </Link>
          ))}
        </div>
      ) : <div className="card"><Empty>{q && data ? 'Kein Kunde gefunden.' : data ? 'Noch keine Kunden. Mit „Neues LV“ legen Sie den Kunden gleich mit an.' : 'Lade …'}</Empty></div>}
      {create && <CustomerForm onClose={() => { setCreate(false); reload(); }} />}
    </div>
  );
}

export function CustomerForm({ customer, onClose }) {
  const [c, setC] = useState(customer || { name: '', contact: '', email: '', phone: '', address: '', notes: '' });
  const [run, busy] = useAction();
  const team = useLoad('/users');
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value });
  const save = async () => { const r = await run(() => (c.id ? api.patch(`/customers/${c.id}`, c) : api.post('/customers', c)), 'Kunde gespeichert'); if (r) onClose(r); };
  return (
    <Modal title={c.id ? 'Kunde bearbeiten' : 'Neuer Kunde'} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>Abbrechen</button><button className="btn primary" disabled={busy || !c.name.trim()} onClick={save}>Speichern</button></>}>
      <div className="grid g2">
        <Field label="Firma / Name *"><input autoFocus value={c.name} onChange={set('name')} /></Field>
        <Field label="Ansprechpartner"><input value={c.contact || ''} onChange={set('contact')} placeholder="Herr/Frau …" /></Field>
        <Field label="E-Mail"><input type="email" value={c.email || ''} onChange={set('email')} /></Field>
        <Field label="Telefon"><input value={c.phone || ''} onChange={set('phone')} /></Field>
        {c.id && team.data?.length > 1 && <Field label="Betreuer"><select value={c.owner_id || ''} onChange={(e) => setC({ ...c, owner_id: Number(e.target.value) || null })}><option value="">niemand</option>{team.data.filter((u) => u.active || u.id === c.owner_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>}
      </div>
      <Field label="Adresse" style={{ marginTop: 12 }}><textarea rows={2} value={c.address || ''} onChange={set('address')} /></Field>
      <Field label="Notizen" style={{ marginTop: 12 }}><textarea rows={2} value={c.notes || ''} onChange={set('notes')} placeholder="Konditionen, Besonderheiten …" /></Field>
    </Modal>
  );
}
