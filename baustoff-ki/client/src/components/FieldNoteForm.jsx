// „Ans Büro“: in Sekunden vom Handy aus. Foto oder Sprache genügt, alles andere ist freiwillig.
import { useRef, useState } from 'react';
import { api } from '../api.js';
import { Field, Modal, useAction, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';
import { VoiceRecorder } from './Voice.jsx';
import { TOPICS } from '../../../shared/fieldNote.js';

const iso = (n) => { const d = new Date(Date.now() + n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const DUE = [['', 'keine Eile'], [iso(0), 'heute'], [iso(1), 'morgen'], [iso(7), 'in einer Woche']];

export default function FieldNoteForm({ project, onClose, onDone }) {
  const customers = useLoad(project ? null : '/customers?sort=umsatz');
  const [f, setF] = useState({ customer: project?.customer_name || '', topic: project ? 'Sonstiges' : TOPICS[0], text: '', due: '' });
  const [files, setFiles] = useState([]);
  const [run, busy] = useAction();
  const cam = useRef(); const pick = useRef();
  const typed = f.customer.trim().toLowerCase();
  const list = customers.data || [];
  const known = list.find((c) => c.name.toLowerCase() === typed);
  const hits = project || known ? [] : list.filter((c) => !typed || c.name.toLowerCase().includes(typed)).slice(0, 4);
  const add = (e) => { const n = [...e.target.files]; e.target.value = ''; setFiles((x) => [...x, ...n].slice(0, 12)); };
  const send = async () => {
    const r = await run(() => api.upload('/field-notes', files, { customer_id: known?.id, customer_name: f.customer.trim(), topic: f.topic, text: f.text, due_date: f.due, project_id: project?.id }, 'files'), 'Ist im Büro angekommen');
    if (r) { onDone?.(r); onClose(); }
  };
  return (
    <Modal title="Ans Büro" onClose={onClose} footer={<button className="btn primary big-cta grow" disabled={busy || (!files.length && !f.text.trim())} onClick={send}><Icon name="send" /> {busy ? 'Wird geschickt …' : 'Ans Büro schicken'}</button>}>
      <div className="stack">
        <div className="bigpicks">
          <button type="button" className="btn bigpick" onClick={() => cam.current.click()}><Icon name="camera" size={24} /> Foto</button>
          <VoiceRecorder onFile={(x) => setFiles((l) => [...l, x])} />
          <button type="button" className="btn bigpick" onClick={() => pick.current.click()}><Icon name="file" size={24} /> Datei</button>
          <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={add} /><input ref={pick} type="file" hidden multiple onChange={add} />
        </div>
        {files.map((x, i) => <div key={`${x.name}${i}`} className="filechip"><Icon name={x.type.startsWith('audio') ? 'mic' : x.type.startsWith('image') ? 'camera' : 'file'} /><b className="grow">{x.name}</b><button type="button" className="btn sm ghost" aria-label="Entfernen" onClick={() => setFiles(files.filter((_, k) => k !== i))}><Icon name="x" size={16} /></button></div>)}
        <Field label="Notiz"><textarea rows={3} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="Tippen oder über die Tastatur diktieren" /></Field>
        {project ? <div className="filechip"><Icon name="folder" /><span className="grow"><b>{project.name}</b><br /><span className="muted small">{project.customer_name}</span></span></div> : <div>
          <Field label="Kunde"><input autoComplete="off" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} placeholder="Name eingeben oder auswählen" /></Field>
          {hits.length > 0 && <div className="row" style={{ marginTop: 8, gap: 6 }}>{hits.map((c) => <button key={c.id} type="button" className="pill" onClick={() => setF({ ...f, customer: c.name })}>{c.name}</button>)}</div>}
        </div>}
        <div className="f"><span>Was soll das Büro tun?</span><div className="row" style={{ gap: 6 }}>{TOPICS.map((t) => <button key={t} type="button" className={`pill ${f.topic === t ? 'on' : ''}`} onClick={() => setF({ ...f, topic: t })}>{t}</button>)}</div></div>
        <div className="f"><span>Bis wann?</span><div className="row" style={{ gap: 6 }}>{DUE.map(([v, l]) => <button key={l} type="button" className={`pill ${f.due === v ? 'on' : ''}`} onClick={() => setF({ ...f, due: v })}>{l}</button>)}</div></div>
      </div>
    </Modal>
  );
}
