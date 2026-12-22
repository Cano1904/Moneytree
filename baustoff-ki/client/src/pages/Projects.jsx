// Alle LVs auf einen Blick, gefiltert nach Phase
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Empty, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../App.jsx';
import { PHASES, phaseOf } from '../../../shared/status.js';
import { fmtDate, fmtEUR } from '../../../shared/format.js';

/** Eine Zeile je LV – auch in der Kundenakte verwendet. */
export function LvRow({ p, showCustomer }) {
  const phase = phaseOf(p.status);
  const t = p.totals || { count: 0, priced: 0, net: 0 };
  return (
    <Link to={`/projekte/${p.id}`} className="lvrow">
      <div><b className="lvname">{p.name}</b><div className="muted small">{showCustomer ? p.customer_name || 'ohne Kunde' : p.site || p.number}</div></div>
      <div className="hide-sm"><div className="muted small">Preise</div>{t.count ? <div className="row" style={{ flexWrap: 'nowrap' }}><div className="progress" style={{ width: 70 }}><i style={{ width: `${(t.priced / t.count) * 100}%` }} /></div><span className="small">{t.priced}/{t.count}</span></div> : <span className="muted">kein LV</span>}</div>
      <div className="hide-sm"><div className="muted small">Zuständig</div>{p.owner_name || '–'}</div>
      <div className="num"><b>{t.net ? fmtEUR(t.net) : '–'}</b><div className="muted small">netto</div></div>
      <div className="right"><Badge color={phase.color}>{phase.label}</Badge><div className="muted small" style={{ marginTop: 4 }}>{fmtDate(p.updated_at)}</div></div>
    </Link>
  );
}

export default function Projects() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const { openNewLv } = useApp();
  const phase = sp.get('phase') || '';
  const { data } = useLoad(`/projects?totals=1&q=${encodeURIComponent(q)}${phase ? `&phase=${phase}` : ''}`, [q, phase]);
  return (
    <div className="page">
      <div className="head"><h1>LVs</h1><button className="btn primary hide-mobile" onClick={() => openNewLv()}><Icon name="plus" /> Neues LV</button></div>
      <div className="filterbar">
        <div className="row scrollx" style={{ gap: 6 }}>
          <button className={`pill ${!phase ? 'on' : ''}`} onClick={() => setSp({})}>Alle</button>
          {PHASES.map((p) => <button key={p.id} className={`pill ${phase === p.id ? 'on' : ''}`} onClick={() => setSp({ phase: p.id })}>{p.label}</button>)}
        </div>
        <span className="grow" />
        <input className="lvsearch" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bauvorhaben oder Kunde" />
      </div>
      <div className="card" style={{ padding: 0 }}>
        {data?.length ? data.map((p) => <LvRow key={p.id} p={p} showCustomer />)
          : <Empty>{!data ? 'Lade …' : phase || q ? 'Keine LVs in dieser Ansicht.' : <>Noch keine LVs.<br /><button className="btn primary" style={{ marginTop: 12 }} onClick={() => openNewLv()}>Erstes LV hochladen</button></>}</Empty>}
      </div>
    </div>
  );
}
