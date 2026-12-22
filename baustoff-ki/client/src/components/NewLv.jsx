// "Neues LV": Datei ablegen → Kunde → fertig. Alles Weitere ist optional und später änderbar.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Dropzone, Field, Modal, useAction, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';
import { useApp } from '../App.jsx';
import { TEST } from '../testversion.js';

export const LV_ACCEPT = '.pdf,.xlsx,.xlsm,.csv,.docx,.x81,.x82,.x83,.x84,.x86,.d83,.p83,.d81,.xml,.png,.jpg,.jpeg,.txt';
/** „Beispiel-LV_Aussenanlagen.pdf“ → „Beispiel-LV Aussenanlagen“ (Fotos haben keinen brauchbaren Namen) */
const nameFromFile = (n) => { const x = n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(); return /^(image|img|foto|photo|scan|dokument|document)?[\s\-\d.]*$/i.test(x) ? '' : x; };

export default function NewLv({ customer, file: initialFile, onClose }) {
  const customers = useLoad(customer ? null : '/customers');
  const [custName, setCustName] = useState(customer?.name || '');
  const [f, setF] = useState({ name: initialFile ? nameFromFile(initialFile.name) : '', site: '', contact_name: '', contact_email: '', due_date: '' });
  const [file, setFile] = useState(initialFile || null);
  const [created, setCreated] = useState(null);
  const [run, busy] = useAction();
  const nav = useNavigate();
  const { refreshCounts } = useApp();
  const list = customers.data || [];
  const typed = custName.trim().toLowerCase();
  const known = list.find((c) => c.name.toLowerCase() === typed);
  const hits = !customer && !known ? list.filter((c) => !typed || c.name.toLowerCase().includes(typed)).slice(0, 4) : [];
  const pickFile = (x) => { setFile(x); setF((o) => ({ ...o, name: o.name || nameFromFile(x.name) })); };
  const ready = f.name.trim() && (customer || typed);
  const submit = async (e) => {
    e?.preventDefault();
    if (!ready || busy) return;
    const cust = customer || known;
    const res = await run(async () => {
      // Schlägt nur das Einlesen fehl, wird beim nächsten Versuch dasselbe Projekt weiterverwendet
      const body = { ...f, contact_name: f.contact_name || cust?.contact || '', contact_email: f.contact_email || cust?.email || '', customer_id: cust?.id, customer_name: cust ? undefined : custName.trim(), mode: 'galabau' };
      const p = created || await api.post('/projects', body);
      setCreated(p);
      const r = file ? await api.upload(`/projects/${p.id}/lvs/upload`, file, { useAi: 'true' }) : await api.post(`/projects/${p.id}/lvs`, { name: 'LV' });
      return { p, count: r.count, warnings: r.info?.warnings };
    }, (r) => (file ? `${r.count} Positionen erkannt – bitte kurz prüfen` : 'LV angelegt'));
    if (res) { refreshCounts?.(); onClose(); nav(`/projekte/${res.p.id}?tab=lv`, { state: { warnings: res.warnings } }); }
  };
  return (
    <Modal title="Neues LV" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Abbrechen</button>
      <button className="btn primary" disabled={busy || !ready} onClick={submit}>{busy ? 'LV wird gelesen …' : <>{file ? 'LV einlesen' : 'Ohne Datei anlegen'} <Icon name="arrow" /></>}</button>
    </>}>
      <form className="stack" onSubmit={submit}>
        {file ? (
          <div className="filechip"><Icon name="file" /><b className="grow">{file.name}</b><span className="muted small">{Math.ceil(file.size / 1024)} KB</span><button type="button" className="btn sm ghost" aria-label="Datei entfernen" onClick={() => setFile(null)}><Icon name="x" size={16} /></button></div>
        ) : (
          <><Dropzone camera onFiles={(fs) => pickFile(fs[0])} accept={LV_ACCEPT} label="LV hier ablegen oder antippen" hint="PDF, Excel, GAEB, Word oder Foto" />
            {TEST && <button type="button" className="btn" onClick={async () => pickFile(await globalThis.emcaTest.beispielLv())}><Icon name="file" /> Kein LV zur Hand? Beispiel-LV verwenden</button>}</>
        )}
        {customer ? (
          <div className="filechip"><Icon name="users" /><span className="grow"><span className="muted small">Kunde</span><br /><b>{customer.name}</b></span></div>
        ) : (
          <div>
            <Field label="Kunde"><input autoFocus autoComplete="off" value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Name eingeben oder auswählen" /></Field>
            {hits.length > 0 && <div className="row" style={{ marginTop: 8, gap: 6 }}>{hits.map((c) => <button key={c.id} type="button" className="pill" onClick={() => setCustName(c.name)}>{c.name}</button>)}</div>}
            {typed && customers.data && !known && <div className="muted small" style={{ marginTop: 6 }}>„{custName.trim()}“ wird als neuer Kunde angelegt.</div>}
          </div>
        )}
        <Field label="Bauvorhaben"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Außenanlagen Kita Sonnenschein" /></Field>
        <details>
          <summary>Weitere Angaben (optional)</summary>
          <div className="grid g2" style={{ marginTop: 12 }}>
            <Field label="Abgabetermin"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
            <Field label="Baustelle"><input value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })} placeholder="Ort / Straße" /></Field>
            <Field label="Ansprechpartner"><input value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} placeholder={customer?.contact || known?.contact || ''} /></Field>
            <Field label="E-Mail"><input type="email" value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} placeholder={customer?.email || known?.email || ''} /></Field>
          </div>
        </details>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
