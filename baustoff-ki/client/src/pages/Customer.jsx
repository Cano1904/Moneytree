// Kundenakte: alle LVs des Kunden – laufend, abgeschlossen (Auftrag), verloren – mit Umsatz
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Empty, Modal, Tabs, copyText, useAction, useLoad, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { api } from '../api.js';
import { TEST } from '../testversion.js';
import { absUrl } from '../links.js';
import { LvRow } from './Projects.jsx';
import { useApp } from '../App.jsx';
import { CustomerForm, custInitials } from './Customers.jsx';
import { fmtEUR } from '../../../shared/format.js';

const GROUP = (p) => (p.status === 'auftrag' ? 'won' : p.status === 'verloren' ? 'lost' : 'running');

export default function Customer() {
  const { id } = useParams();
  const { data: c, reload } = useLoad(`/customers/${id}`, [id]);
  const [chosen, setTab] = useState(null);
  const [edit, setEdit] = useState(false);
  const { openNewLv } = useApp();
  const [invite, setInvite] = useState(null);
  const [run] = useAction();
  const toast = useToast();
  if (!c) return <div className="page muted">Lade …</div>;
  const count = (g) => c.projects.filter((p) => GROUP(p) === g).length;
  const tab = chosen || ['running', 'won', 'lost'].find(count) || 'running';
  const list = c.projects.filter((p) => tab === 'all' || GROUP(p) === tab);
  return (
    <div className="page">
      <div className="hero" style={{ backgroundImage: 'url(/img/paving.jpg)', minHeight: 170 }}>
        <div className="hero-inner">
          <div className="row" style={{ gap: 16, alignItems: 'center' }}>
            <span className="cust-logo" style={{ width: 64, height: 64, fontSize: 22, borderRadius: 18, background: 'rgba(255,255,255,.16)', border: '1px solid rgba(255,255,255,.3)' }}>{custInitials(c.name)}</span>
            <div>
              <div className="small" style={{ opacity: 0.8 }}><Link to="/kunden" style={{ color: '#fff' }}>Kunden</Link></div>
              <h1>{c.name}</h1>
              <p>{[c.contact, c.phone, c.email].filter(Boolean).join(' · ') || 'Kontaktdaten ergänzen'}</p>
            </div>
          </div>
          <div className="row">
            <button className="btn" onClick={() => setEdit(true)}><Icon name="edit" /> Bearbeiten</button>
            {c.phone && <a className="btn" href={`tel:${c.phone}`}><Icon name="phone" /> Anrufen</a>}
            {!c.portal_user_id && !TEST && <button className="btn" onClick={async () => { const r = await run(() => api.post(`/customers/${id}/invite`)); if (r) setInvite(absUrl(`/einladung/${r.code}`)); }}><Icon name="send" /> Einladen</button>}
            <button className="btn primary" onClick={() => openNewLv({ customer: c })}><Icon name="plus" /> Neues LV</button>
          </div>
        </div>
      </div>
      <div className="phases">
        <div><b>{c.stats.running}</b><span>laufende LVs</span></div>
        <div><b>{fmtEUR(c.stats.pipeline)}</b><span>möglicher Umsatz</span></div>
        <div><b>{fmtEUR(c.stats.revenue)}</b><span>Umsatz aus {c.stats.won} {c.stats.won === 1 ? 'Auftrag' : 'Aufträgen'}</span></div>
        <div><b>{c.stats.win_rate !== null ? `${c.stats.win_rate} %` : '–'}</b><span>Angebote gewonnen</span></div>
      </div>
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: '6px 18px 0' }}>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'running', label: 'Laufend', count: count('running') }, { id: 'won', label: 'Abgeschlossen', count: count('won') }, { id: 'lost', label: 'Verloren', count: count('lost') }, { id: 'all', label: 'Alle' }]} />
        </div>
        {list.length ? list.map((p) => (
          <LvRow key={p.id} p={{ ...p, totals: { count: p.lvs.reduce((n, l) => n + l.totals.count, 0), priced: p.lvs.reduce((n, l) => n + l.totals.priced, 0), net: p.value } }} />
        )) : <Empty>{tab === 'running' ? 'Keine laufenden LVs.' : tab === 'won' ? 'Noch keine Aufträge mit diesem Kunden.' : 'Keine Einträge.'}</Empty>}
      </div>
      {c.notes && <div className="card"><h3>Notizen</h3><div style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</div></div>}
      {invite && (
        <Modal title="Kunden einladen" onClose={() => setInvite(null)} footer={<><button className="btn" onClick={async () => { if (await copyText(invite)) toast('Link kopiert', 'ok'); }}>Link kopieren</button><a className="btn primary" href={`mailto:${encodeURIComponent(c.email || '')}?subject=${encodeURIComponent('Ihr Zugang zu Emca')}&body=${encodeURIComponent(`Guten Tag${c.contact ? ` ${c.contact}` : ''},\n\nüber diesen Link können Sie Ihre LVs direkt an uns schicken und Angebote vergleichen:\n${invite}\n\nFreundliche Grüße`)}`}><Icon name="mail" /> Mail vorbereiten</a></>}>
          <p>Über diesen Link legt {c.contact || c.name} einen eigenen Zugang an. LVs aus dem Kundenportal landen dann direkt in dieser Kundenakte.</p>
          <input readOnly value={invite} aria-label="Einladungslink" onFocus={(e) => e.target.select()} />
        </Modal>
      )}
      {edit && <CustomerForm customer={c} onClose={() => { setEdit(false); reload(); }} />}
    </div>
  );
}
