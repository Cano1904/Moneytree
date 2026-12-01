// Kundenakte: alle LVs des Kunden – laufend, abgeschlossen (Auftrag), verloren – mit Umsatz
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Empty, Tabs, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import NewLv from '../components/NewLv.jsx';
import { CustomerForm, custInitials } from './Customers.jsx';
import { PROJECT_STATUS, statusLabel } from '../../../shared/status.js';
import { fmtDate, fmtEUR } from '../../../shared/format.js';

const GROUP = (p) => (p.status === 'auftrag' ? 'won' : p.status === 'verloren' ? 'lost' : 'running');

export default function Customer() {
  const { id } = useParams();
  const { data: c, reload } = useLoad(`/customers/${id}`, [id]);
  const [tab, setTab] = useState('running');
  const [edit, setEdit] = useState(false);
  const [newLv, setNewLv] = useState(false);
  if (!c) return <div className="page muted">Lade …</div>;
  const list = c.projects.filter((p) => tab === 'all' || GROUP(p) === tab);
  const count = (g) => c.projects.filter((p) => GROUP(p) === g).length;
  return (
    <div className="page">
      <div className="hero" style={{ backgroundImage: 'url(/img/paving.jpg)', minHeight: 170 }}>
        <div className="hero-inner">
          <div className="row" style={{ gap: 16, alignItems: 'center' }}>
            <span className="cust-logo" style={{ width: 64, height: 64, fontSize: 22, borderRadius: 18, background: 'rgba(255,255,255,.16)', border: '1px solid rgba(255,255,255,.3)' }}>{custInitials(c.name)}</span>
            <div>
              <div className="small" style={{ opacity: 0.8 }}><Link to="/kunden" style={{ color: '#fff' }}>Kunden</Link> › Kundenakte</div>
              <h1>{c.name}</h1>
              <p>{[c.contact, c.phone, c.email].filter(Boolean).join(' · ') || 'Kontaktdaten ergänzen'}</p>
            </div>
          </div>
          <div className="row">
            <button className="btn" onClick={() => setEdit(true)}><Icon name="edit" /> Bearbeiten</button>
            {c.phone && <a className="btn" href={`tel:${c.phone}`}><Icon name="phone" /> Anrufen</a>}
            <button className="btn primary" onClick={() => setNewLv(true)}><Icon name="plus" /> Neues LV für {c.name.split(' ')[0]}</button>
          </div>
        </div>
      </div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="kpi-ico"><Icon name="euro" /></div><div className="l">Umsatz (Aufträge)</div><div className="v">{fmtEUR(c.stats.revenue)}</div><div className="muted small">{c.stats.won} Auftrag/Aufträge</div></div>
        <div className="card kpi"><div className="kpi-ico amber"><Icon name="trend" /></div><div className="l">Mögliches Volumen (laufend)</div><div className="v">{fmtEUR(c.stats.pipeline)}</div><div className="muted small">{c.stats.running} laufende LVs</div></div>
        <div className="card kpi"><div className="kpi-ico blue"><Icon name="check" /></div><div className="l">Abschlussquote</div><div className="v">{c.stats.win_rate !== null ? `${c.stats.win_rate} %` : '–'}</div><div className="muted small">{c.stats.won} gewonnen · {c.stats.lost} verloren</div></div>
        <div className="card kpi"><div className="kpi-ico"><Icon name="file" /></div><div className="l">LVs gesamt</div><div className="v">{c.stats.lvs}</div><div className="muted small">in {c.projects.length} Bauvorhaben</div></div>
      </div>
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: '6px 18px 0' }}>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'running', label: 'Laufend', count: count('running') }, { id: 'won', label: 'Abgeschlossen (Auftrag)', count: count('won') }, { id: 'lost', label: 'Verloren', count: count('lost') }, { id: 'all', label: 'Alle' }]} />
        </div>
        {list.length ? list.map((p) => (
          <Link key={p.id} to={`/projekte/${p.id}?tab=lv`} className="lvrow">
            <div>
              <b style={{ color: 'var(--brand)' }}>{p.name}</b>
              <div className="row small muted" style={{ gap: 12, marginTop: 4 }}>
                <span className="meta"><Icon name="file" size={14} />{p.lvs.length ? p.lvs.map((l) => l.name).join(', ') : 'kein LV'}</span>
                {p.site && <span className="meta"><Icon name="home" size={14} />{p.site}</span>}
              </div>
            </div>
            <div className="hide-sm"><div className="muted small">Positionen</div><b>{p.lvs.reduce((s, l) => s + l.totals.priced, 0)}/{p.lvs.reduce((s, l) => s + l.totals.count, 0)} bepreist</b></div>
            <div className="hide-sm"><div className="muted small">Verantwortlich</div><b>{p.owner_name || '–'}</b></div>
            <div className="hide-sm"><div className="muted small">{p.offer_net !== null ? 'Angebot netto' : 'Kalkuliert netto'}</div><b>{fmtEUR(p.value)}</b></div>
            <div className="right"><Badge color={PROJECT_STATUS.find((s) => s.id === p.status)?.color}>{statusLabel(p.status)}</Badge><div className="muted small" style={{ marginTop: 4 }}>{fmtDate(p.updated_at)}</div></div>
          </Link>
        )) : <Empty>{tab === 'running' ? 'Keine laufenden LVs.' : tab === 'won' ? 'Noch keine Aufträge mit diesem Kunden.' : 'Keine Einträge.'}</Empty>}
      </div>
      {c.notes && <div className="card"><h3>Notizen</h3><div style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</div></div>}
      {edit && <CustomerForm customer={c} onClose={() => { setEdit(false); reload(); }} />}
      {newLv && <NewLv customer={c} onClose={() => setNewLv(false)} />}
    </div>
  );
}
