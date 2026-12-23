// LV oder Auftrag in die Auftragsbörse stellen: zeigt genau, was öffentlich wird
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Field, Modal, copyText, useAction, useAsk, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { TENDER_KIND, hasContact } from '../../../shared/tender.js';
import { fmtDate } from '../../../shared/format.js';
import { TEST } from '../testversion.js';
import { absUrl } from '../links.js';

const inDays = (n) => { const d = new Date(Date.now() + n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const place = (site) => (site || '').split(',').at(-1).trim();

function PublishForm({ q, setData, onClose }) {
  const job = q.positions.length === 1 && q.positions[0].unit === 'psch';
  const [f, setF] = useState({ kind: q.public_kind || (job ? 'auftrag' : 'material'), title: q.public_title || '', region: q.public_region || (/\d{5}/.test(place(q.site)) ? place(q.site) : ''), text: q.public_text || '', deadline: q.deadline && q.deadline >= inDays(0) ? q.deadline : inDays(14), show_file: Boolean(q.public_file) });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const contact = [f.title, f.region, f.text, ...q.positions.map((p) => `${p.short_text} ${p.long_text || ''}`)].some(hasContact);
  const save = async (e) => { e.preventDefault(); const r = await run(() => api.post(`/portal/requests/${q.id}/publish`, f), q.public_code ? 'Änderungen sind öffentlich' : 'Ihr Auftrag steht in der Auftragsbörse'); if (r) { setData(r); onClose(); } };
  return (
    <Modal title={q.public_code ? 'Ausschreibung ändern' : 'Öffentlich ausschreiben'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" form="pubform" disabled={busy || !f.title.trim() || !f.region.trim()}>{q.public_code ? 'Speichern' : 'Öffentlich einstellen'}</button></>}>
      <form id="pubform" className="stack" onSubmit={save}>
        <div className="role-pick three">{Object.entries(TENDER_KIND).map(([k, v]) => <button type="button" key={k} className={f.kind === k ? 'on' : ''} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}><b>{v.label}</b><span>{v.hint}</span></button>)}</div>
        <Field label="Öffentlicher Titel"><input value={f.title} onChange={set('title')} placeholder="z. B. 80 m² Hofeinfahrt pflastern" maxLength={160} /></Field>
        <div className="grid g2"><Field label="PLZ und Ort (ohne Straße)"><input value={f.region} onChange={set('region')} placeholder="70565 Stuttgart" /></Field><Field label="Angebote bis"><input type="date" min={inDays(0)} max={inDays(119)} value={f.deadline} onChange={set('deadline')} /></Field></div>
        <Field label="Beschreibung (optional)"><textarea rows={4} value={f.text} onChange={set('text')} placeholder="Zufahrt, Zeitraum, Besonderheiten" /></Field>
        {q.has_file && <label className="row"><input type="checkbox" checked={f.show_file} onChange={set('show_file')} /> Originaldatei „{q.file_name}“ öffentlich zeigen</label>}
        {contact && <div className="callout warn">Im Text steht vermutlich eine Telefonnummer oder E-Mail. Die wäre für jeden sichtbar.</div>}
        <div className="callout small"><b>Für jeden sichtbar:</b> diese Angaben und alle Positionen mit Beschreibung. <b>Nicht öffentlich:</b> Ihr Name, Telefon, E-Mail und die genaue Baustelle. Die bekommt der Betrieb, dem Sie zusagen, und {q.house}, falls von dort ein Angebot kommt.</div>
      </form>
    </Modal>
  );
}

export default function Publish({ q, setData }) {
  const [form, setForm] = useState(false);
  const [run] = useAction();
  const ask = useAsk();
  const toast = useToast();
  const link = absUrl(`/boerse/${q.public_code}`);
  if (q.public_blocked) return <div className="callout warn">Diese Ausschreibung wurde vom Betreiber aus der Auftragsbörse genommen.</div>;
  return (
    <div className="card row between publish">
      <Icon name="layers" size={24} />
      {q.public_code ? <>
        <div className="grow"><b>Steht in der Auftragsbörse</b><div className="muted small">„{q.public_title}“ bis {fmtDate(q.deadline)}. Neue Angebote erscheinen automatisch im Vergleich.</div></div>
        <div className="row"><Link className="btn sm" to={`/boerse/${q.public_code}`}>Ansehen</Link>{!TEST && <button className="btn sm" onClick={async () => { if (await copyText(link)) toast('Link kopiert', 'ok'); }}>Link kopieren</button>}<button className="btn sm" onClick={() => setForm(true)}>Ändern</button>
          <button className="btn sm ghost" onClick={async () => { if (await ask({ title: 'Aus der Auftragsbörse nehmen?', text: 'Neue Betriebe können dann nicht mehr anbieten. Begonnene Angebote laufen weiter.', ok: 'Herausnehmen' })) { const r = await run(() => api.post(`/portal/requests/${q.id}/unpublish`), 'Nicht mehr öffentlich'); if (r) setData(r); } }}>Herausnehmen</button></div>
      </> : <>
        <div className="grow"><b>Öffentlich ausschreiben</b><div className="muted small">Auch Betriebe, die Sie noch nicht kennen, können anbieten. Ihr Name bleibt bis zur Zusage verborgen.</div></div>
        <button className="btn" disabled={!q.positions.length} onClick={() => setForm(true)}>In die Auftragsbörse stellen</button>
      </>}
      {form && <PublishForm q={q} setData={setData} onClose={() => setForm(false)} />}
    </div>
  );
}
