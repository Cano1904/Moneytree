// Adressbuch: Händler, bei denen der Kunde anfragt
import { useState } from 'react';
import { api } from '../api.js';
import { Empty, Field, Modal, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export function DealerForm({ dealer, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', contact: '', email: '', phone: '', ...dealer });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => { e.preventDefault(); const r = await run(() => (dealer?.id ? api.patch(`/portal/dealers/${dealer.id}`, f) : api.post('/portal/dealers', f)), 'Händler gespeichert'); if (r) onSaved(r); };
  return (
    <Modal title={dealer?.id ? 'Händler bearbeiten' : 'Händler hinzufügen'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" form="dealerform" disabled={busy || !f.name.trim()}>Speichern</button></>}>
      <form id="dealerform" className="stack" onSubmit={save}>
        <Field label="Name des Händlers"><input autoFocus value={f.name} onChange={set('name')} placeholder="z. B. Baustoffe Nord" /></Field>
        <Field label="Ansprechpartner (optional)"><input value={f.contact || ''} onChange={set('contact')} /></Field>
        <div className="grid g2"><Field label="E-Mail"><input type="email" value={f.email || ''} onChange={set('email')} /></Field><Field label="Telefon / WhatsApp"><input type="tel" value={f.phone || ''} onChange={set('phone')} /></Field></div>
      </form>
    </Modal>
  );
}

export default function Dealers() {
  const { data, setData } = useLoad('/portal/dealers');
  const over = useLoad('/portal/overview');
  const [edit, setEdit] = useState(null);
  const [run] = useAction();
  const ask = useAsk();
  if (!data) return <div className="muted">Lade …</div>;
  return (
    <div className="pnarrow">
      <div className="head"><h1>Händler</h1><button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" /> Händler</button></div>
      <div className="card plist">
        {over.data && <div className="suprow"><span className="grow"><b>{over.data.house}</b><small>bekommt Ihre Anfragen direkt in Emca</small></span></div>}
        {data.map((d) => (
          <div key={d.id} className="suprow">
            <span className="grow"><b>{d.name}</b><small>{[d.contact, d.email, d.phone].filter(Boolean).join(' · ') || 'Kontaktdaten ergänzen'}</small></span>
            {d.phone && <a className="btn sm ghost" href={`tel:${d.phone}`} aria-label={`${d.name} anrufen`}><Icon name="phone" size={16} /></a>}
            <button className="btn sm ghost" onClick={() => setEdit(d)} aria-label={`${d.name} bearbeiten`}><Icon name="edit" size={16} /></button>
            <button className="btn sm ghost" aria-label={`${d.name} löschen`} onClick={async () => { if (await ask({ title: `${d.name} löschen?`, text: 'Bereits verschickte Anfragen und erhaltene Angebote bleiben erhalten.', ok: 'Löschen', danger: true })) { const r = await run(() => api.del(`/portal/dealers/${d.id}`), 'Händler gelöscht'); if (r) setData(r); } }}><Icon name="trash" size={16} /></button>
          </div>
        ))}
        {!data.length && <Empty>Tragen Sie hier die Händler ein, bei denen Sie sonst anfragen.<br />Je mehr Angebote, desto aussagekräftiger der Vergleich.</Empty>}
      </div>
      {edit && <DealerForm dealer={edit} onClose={() => setEdit(null)} onSaved={(r) => { setData(r); setEdit(null); }} />}
    </div>
  );
}
