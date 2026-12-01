// Kundenübersicht: jeder Kunde mit laufenden/abgeschlossenen LVs und Umsatz
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Field, Modal, Seg, useAction, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import NewLv from '../components/NewLv.jsx';
import { fmtEUR, fmtDate } from '../../../shared/format.js';

export const custInitials = (n = '') => n.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-ZÄÖÜa-zäöü]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

export default function Customers() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('umsatz');
  const { data, reload } = useLoad(`/customers?q=${encodeURIComponent(q)}&sort=${sort}`, [q, sort]);
  const [create, setCreate] = useState(false);
  const newLv = sp.get('neu') === '1';
  const sum = (k) => (data || []).reduce((s, c) => s + c.stats[k], 0);
  return (
    <div className="page">
      <div className="head">
        <div><h1>Kunden</h1><div className="muted">Alle LVs nach Kunden sortiert – laufend, abgeschlossen und Umsatz auf einen Blick.</div></div>
        <div className="row">
          <button className="btn" onClick={() => setCreate(true)}><Icon name="user" /> Neuer Kunde</button>
          <button className="btn primary" onClick={() => setSp({ neu: '1' })}><Icon name="plus" /> Neues LV</button>
        </div>
      </div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="kpi-ico"><Icon name="users" /></div><div className="l">Kunden</div><div className="v">{data?.length ?? '–'}</div></div>
        <div className="card kpi"><div className="kpi-ico blue"><Icon name="layers" /></div><div className="l">Laufende LVs</div><div className="v">{data ? sum('running') : '–'}</div></div>
        <div className="card kpi"><div className="kpi-ico amber"><Icon name="trend" /></div><div className="l">Offenes Angebotsvolumen</div><div className="v">{data ? fmtEUR(sum('pipeline')) : '–'}</div></div>
        <div className="card kpi"><div className="kpi-ico"><Icon name="euro" /></div><div className="l">Umsatz (Aufträge)</div><div className="v">{data ? fmtEUR(sum('revenue')) : '–'}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="search grow" style={{ position: 'relative', maxWidth: 420 }}><Icon name="search" className="search-ico" /><input style={{ paddingLeft: 40 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kunde, Ansprechpartner oder E-Mail" /></div>
        <Seg options={[{ value: 'umsatz', label: 'nach Volumen' }, { value: 'name', label: 'A–Z' }]} value={sort} onChange={setSort} />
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
                <div><b>{c.stats.running}</b><small>laufend</small></div>
                <div><b style={{ color: 'var(--green)' }}>{c.stats.won}</b><small>Aufträge</small></div>
                <div><b>{c.stats.lvs}</b><small>LVs gesamt</small></div>
              </div>
              <div className="cust-money"><span>Umsatz <b>{fmtEUR(c.stats.revenue)}</b></span><span>offen <b>{fmtEUR(c.stats.pipeline)}</b></span></div>
              {c.stats.last && <div className="muted small" style={{ marginTop: 6 }}>zuletzt aktiv {fmtDate(c.stats.last)}{c.stats.win_rate !== null ? ` · Abschlussquote ${c.stats.win_rate} %` : ''}</div>}
            </Link>
          ))}
        </div>
      ) : <div className="card"><Empty>{data ? 'Noch keine Kunden. Mit „Neues LV“ legen Sie Kunde, Bauvorhaben und LV in einem Schritt an.' : 'Lade …'}</Empty></div>}
      {create && <CustomerForm onClose={() => { setCreate(false); reload(); }} />}
      {newLv && <NewLv onClose={() => setSp({})} />}
    </div>
  );
}

export function CustomerForm({ customer, onClose }) {
  const [c, setC] = useState(customer || { name: '', contact: '', email: '', phone: '', address: '', notes: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value });
  const save = async () => { const r = await run(() => (c.id ? api.patch(`/customers/${c.id}`, c) : api.post('/customers', c)), 'Kunde gespeichert'); if (r) onClose(r); };
  return (
    <Modal title={c.id ? 'Kunde bearbeiten' : 'Neuer Kunde'} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>Abbrechen</button><button className="btn primary" disabled={busy || !c.name.trim()} onClick={save}>Speichern</button></>}>
      <div className="grid g2">
        <Field label="Firma / Name *"><input autoFocus value={c.name} onChange={set('name')} /></Field>
        <Field label="Ansprechpartner"><input value={c.contact || ''} onChange={set('contact')} placeholder="Herr/Frau …" /></Field>
        <Field label="E-Mail"><input type="email" value={c.email || ''} onChange={set('email')} /></Field>
        <Field label="Telefon"><input value={c.phone || ''} onChange={set('phone')} /></Field>
      </div>
      <Field label="Adresse" style={{ marginTop: 12 }}><textarea rows={2} value={c.address || ''} onChange={set('address')} /></Field>
      <Field label="Notizen" style={{ marginTop: 12 }}><textarea rows={2} value={c.notes || ''} onChange={set('notes')} placeholder="Konditionen, Besonderheiten …" /></Field>
    </Modal>
  );
}
