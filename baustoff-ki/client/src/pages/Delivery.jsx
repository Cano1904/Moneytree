// Lieferung auf der Baustelle annehmen: prüfen, Abweichungen antippen, Fotos, Unterschrift → Lieferschein als PDF
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { DELIVERY_ISSUES } from '../../../shared/order.js';
import { fmtQty } from '../../../shared/format.js';
import { Empty, Field, NumInput, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/** Handyfotos verkleinern: spart Datenvolumen auf der Baustelle und passt immer ins PDF. */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.82); });
    return new File([blob], `${file.name.replace(/\.\w+$/, '') || 'foto'}.jpg`, { type: 'image/jpeg' });
  } catch { return file; }
}

function SignaturePad({ onChange }) {
  const ref = useRef();
  const pen = useRef(null);
  const [empty, setEmpty] = useState(true);
  const setup = () => {
    const c = ref.current; const k = window.devicePixelRatio || 1;
    c.width = c.clientWidth * k; c.height = c.clientHeight * k;
    const g = c.getContext('2d');
    g.scale(k, k); Object.assign(g, { lineWidth: 2.4, lineCap: 'round', lineJoin: 'round', strokeStyle: '#10151c' });
  };
  useEffect(setup, []);
  const at = (e) => { const b = ref.current.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); pen.current = at(e); const g = ref.current.getContext('2d'); g.beginPath(); g.moveTo(...pen.current); g.lineTo(pen.current[0] + 0.1, pen.current[1]); g.stroke(); };
  const move = (e) => { if (!pen.current) return; const p = at(e); const g = ref.current.getContext('2d'); g.beginPath(); g.moveTo(...pen.current); g.lineTo(...p); g.stroke(); pen.current = p; };
  const up = () => { if (!pen.current) return; pen.current = null; setEmpty(false); onChange(ref.current.toDataURL('image/png')); };
  return (
    <div className="signpad">
      <canvas ref={ref} aria-label="Feld für die Unterschrift" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      {empty ? <span className="signhint">Hier mit dem Finger unterschreiben</span> : <button type="button" className="btn sm" onClick={() => { setup(); setEmpty(true); onChange(null); }}>Neu</button>}
    </div>
  );
}

export default function Delivery() {
  const { id } = useParams();
  const { data: o } = useLoad(`/orders/${id}`);
  const nav = useNavigate();
  const ask = useAsk();
  const [run, busy] = useAction();
  const [diff, setDiff] = useState({}); // Position → { issue, issue_qty, note }
  const [photos, setPhotos] = useState([]);
  const [receiver, setReceiver] = useState(null);
  const [note, setNote] = useState('');
  const [sign, setSign] = useState(null);
  const pick = useRef();
  if (!o) return <div className="page muted">Lade …</div>;
  const back = `/projekte/${o.project.id}?tab=auftrag`;
  const items = o.items.filter((i) => i.open > 0);
  const name = receiver ?? o.project.contact_name ?? '';
  if (o.status === 'vorbereitet' || !items.length) return <div className="page narrowpage"><h1>Lieferung annehmen</h1><div className="card"><Empty>{items.length ? 'Diese Ware ist noch nicht bestellt.' : 'Hier ist schon alles angekommen.'}<br /><Link className="btn" style={{ marginTop: 12 }} to={back}>Zum Auftrag</Link></Empty></div></div>;
  const add = async (list) => { const small = await Promise.all([...list].filter((f) => f.type.startsWith('image/')).map(shrink)); setPhotos((p) => [...p, ...small.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 12)); };
  const change = (i, b) => setDiff({ ...diff, [i.id]: b === null ? undefined : { ...(diff[i.id] || { issue_qty: i.open }), ...b } });
  const bad = items.filter((i) => diff[i.id]);
  const save = async () => {
    if (!sign && !(await ask({ title: 'Ohne Unterschrift speichern?', text: 'Zum Beispiel, wenn niemand vor Ort ist.', ok: 'Ohne Unterschrift speichern' }))) return;
    const data = { receiver: name.trim() || null, note, signature: sign, items: bad.map((i) => ({ id: i.id, ...diff[i.id] })) };
    if (await run(() => api.upload(`/orders/${id}/deliveries`, photos.map((p) => p.file), { data: JSON.stringify(data) }, 'files'), bad.length ? 'Lieferschein gespeichert, das Büro weiß Bescheid' : 'Lieferschein gespeichert')) nav(back, { replace: true });
  };
  return (
    <div className="page narrowpage delivery stack">
      <div><div className="muted small"><Link to={back}>{o.project.name}</Link></div><h1>Lieferung annehmen</h1><div className="muted">{o.supplier_name}{o.project.site ? ` · ${o.project.site}` : ''}</div></div>
      <div className="card" style={{ padding: 0 }}>
        <div className="listhead"><h2>Was ist angekommen?</h2><span className="muted small">{bad.length ? `${bad.length} ${bad.length === 1 ? 'Abweichung' : 'Abweichungen'}` : 'alles in Ordnung'}</span></div>
        {items.map((i) => { const d = diff[i.id]; return (
          <div key={i.id} className={`ditem ${d ? 'bad' : ''}`}>
            <div className="row nowrap"><span className="grow"><b>{fmtQty(i.open)} {i.unit}</b><span>{i.text}</span></span>
              <button type="button" className={`btn ${d ? '' : 'success'}`} aria-pressed={!d} onClick={() => change(i, d ? null : { issue: 'fehlt' })}>{d ? 'Doch in Ordnung' : <><Icon name="check" size={16} /> Ist da</>}</button></div>
            {d && <div className="stack">
              <div className="reasons">{DELIVERY_ISSUES.map((x) => <button key={x.id} type="button" className={`btn ${d.issue === x.id ? 'primary' : ''}`} aria-pressed={d.issue === x.id} onClick={() => change(i, { issue: x.id })}>{x.label}</button>)}</div>
              <div className="row"><span>Betroffen</span><NumInput className="dqty" value={d.issue_qty} onCommit={(v) => change(i, { issue_qty: v > 0 ? Math.min(v, i.open) : i.open })} title="Betroffene Menge" /><span className="grow">von {fmtQty(i.open)} {i.unit}</span></div>
              {d.issue !== 'spaeter' && <input value={d.note || ''} onChange={(e) => change(i, { note: e.target.value })} placeholder="Was genau? (optional)" aria-label="Beschreibung" />}
            </div>}
          </div>
        ); })}
      </div>
      <div className="card stack">
        <h2>Fotos</h2>
        <div className="dphotos">{photos.map((p) => <span key={p.url}><img src={p.url} alt="Foto" /><button type="button" aria-label="Foto entfernen" onClick={() => setPhotos(photos.filter((x) => x !== p))}><Icon name="x" size={14} /></button></span>)}
          <button type="button" className="btn addphoto" onClick={() => pick.current.click()}><Icon name="camera" size={22} /> Foto</button></div>
        <input ref={pick} type="file" hidden accept="image/*" multiple onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        <Field label="Bemerkung (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. neben der Garage abgestellt" /></Field>
      </div>
      <div className="card stack">
        <h2>Unterschrift</h2>
        <Field label="Name"><input value={name} onChange={(e) => setReceiver(e.target.value)} placeholder="Wer nimmt die Ware an?" autoComplete="off" /></Field>
        <SignaturePad onChange={setSign} />
      </div>
      <button className="btn primary big-cta" disabled={busy || (sign && !name.trim())} onClick={save}>{busy ? 'Wird gespeichert …' : sign && !name.trim() ? 'Bitte noch den Namen eintragen' : 'Lieferschein speichern'}</button>
    </div>
  );
}
