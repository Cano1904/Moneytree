// "Neues LV": Kunde wählen/anlegen → Bauvorhaben → LV-Datei → direkt in die Preiserfassung
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Dropzone, Field, Modal, useAction, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';

export default function NewLv({ customer, onClose }) {
  const customers = useLoad(customer ? null : '/customers');
  const [custName, setCustName] = useState(customer?.name || '');
  const [f, setF] = useState({ name: '', site: '', contact_name: customer?.contact || '', contact_email: customer?.email || '' });
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const nav = useNavigate();
  const known = (customers.data || []).find((c) => c.name.toLowerCase() === custName.trim().toLowerCase());
  const submit = async (e) => {
    e?.preventDefault();
    const res = await run(async () => {
      const p = await api.post('/projects', { ...f, customer_id: customer?.id || known?.id, customer_name: customer ? undefined : custName.trim(), mode: 'galabau' });
      if (file) await api.upload(`/projects/${p.id}/lvs/upload`, file, { useAi: 'true' });
      else await api.post(`/projects/${p.id}/lvs`, { name: 'LV' });
      return p;
    }, file ? 'LV hochgeladen und analysiert' : 'Projekt angelegt');
    if (res) nav(`/projekte/${res.id}?tab=lv`);
  };
  return (
    <Modal title="Neues LV anlegen" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Abbrechen</button>
      <button className="btn primary" disabled={busy || !f.name.trim() || !(customer || custName.trim())} onClick={submit}>{busy ? 'Wird analysiert …' : <>Weiter zur Preiserfassung <Icon name="arrow" /></>}</button>
    </>}>
      <form className="stack" onSubmit={submit}>
        {customer ? (
          <div className="row"><span className="cust-logo">{customer.name.slice(0, 2).toUpperCase()}</span><div><div className="muted small">Kunde</div><b>{customer.name}</b></div></div>
        ) : (
          <Field label="Kunde *">
            <input list="nl-cust" autoFocus value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Kunden suchen oder neuen Namen eingeben" />
            <datalist id="nl-cust">{(customers.data || []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
            {custName.trim() && <div className="small" style={{ marginTop: 6, color: known ? 'var(--brand-600)' : 'var(--muted)' }}>{known ? '✓ bestehender Kunde' : '＋ wird als neuer Kunde angelegt'}</div>}
          </Field>
        )}
        <div className="grid g2">
          <Field label="Bauvorhaben / Projekt *"><input autoFocus={Boolean(customer)} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Außenanlagen Kita Sonnenschein" /></Field>
          <Field label="Baustelle"><input value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })} placeholder="Ort / Straße" /></Field>
          <Field label="Ansprechpartner"><input value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
          <Field label="E-Mail Ansprechpartner"><input type="email" value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} /></Field>
        </div>
        {file ? (
          <div className="callout row between"><span><Icon name="file" /> <b>{file.name}</b> <span className="muted small">({Math.ceil(file.size / 1024)} KB)</span></span><button type="button" className="btn sm" onClick={() => setFile(null)}>Entfernen</button></div>
        ) : (
          <Dropzone camera onFiles={(fs) => setFile(fs[0])} accept=".pdf,.xlsx,.xlsm,.csv,.docx,.x81,.x82,.x83,.x84,.x86,.d83,.p83,.d81,.xml,.png,.jpg,.jpeg,.txt" label="LV-Datei hier ablegen oder tippen" hint="PDF · Excel · GAEB · Word · Foto – ohne Datei wird ein leeres LV angelegt" />
        )}
      </form>
    </Modal>
  );
}
