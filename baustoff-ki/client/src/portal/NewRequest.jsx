// Neues LV des Kunden: Datei, einfache Liste oder aus Maßen berechnen
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { Dropzone, Field, Seg, useAction, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { TEST } from '../testversion.js';

const ACCEPT = '.pdf,.xlsx,.xlsm,.csv,.docx,.x81,.x82,.x83,.x84,.x86,.d83,.p83,.d81,.xml,.png,.jpg,.jpeg,.txt';
const nameOf = (n) => { const x = n.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim(); return /^(image|img|foto|photo|scan|dokument|document)?[\s\-\d.]*$/i.test(x) ? '' : x; };

export default function NewRequest({ file: first, clearFile }) {
  const { data } = useLoad('/portal/overview');
  const [sp] = useSearchParams();
  const [way, setWay] = useState(sp.get('art') === 'auftrag' ? 'auftrag' : 'datei');
  const [file, setFile] = useState(first);
  const [f, setF] = useState({ name: first ? nameOf(first.name) : '', site: '', text: '' });
  const [run, busy] = useAction();
  const nav = useNavigate();
  useEffect(() => clearFile, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = (x) => { setFile(x); setF((o) => ({ ...o, name: o.name || nameOf(x.name) })); };
  const ready = f.name.trim() && (way === 'datei' ? file : ['liste', 'auftrag'].includes(way) ? f.text.trim() : true);
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    const base = { name: f.name.trim(), site: f.site.trim() };
    const r = await run(() => (way === 'datei' ? api.upload('/portal/requests', file, base) : api.post('/portal/requests', { ...base, text: way === 'liste' ? f.text : '', job: way === 'auftrag' ? f.text : '' })), (x) => (['masse', 'auftrag'].includes(way) ? 'LV angelegt' : `${x.count} ${x.count === 1 ? 'Position' : 'Positionen'} erkannt`));
    if (r) nav(`/lv/${r.id}${way === 'auftrag' ? '?schritt=haendler' : ''}`, { replace: true, state: { warnings: r.warnings, rechner: way === 'masse' } });
  };
  return (
    <form className="pnarrow stack" onSubmit={submit}>
      <h1>Neues LV</h1>
      <Seg value={way} onChange={setWay} options={[{ value: 'datei', label: 'Datei oder Foto' }, { value: 'liste', label: 'Liste eintippen' }, { value: 'masse', label: 'Aus Maßen berechnen' }, { value: 'auftrag', label: 'Auftrag beschreiben' }]} />
      {way === 'datei' && (file ? (
        <div className="filechip"><Icon name="file" /><b className="grow">{file.name}</b><button type="button" className="btn sm ghost" aria-label="Datei entfernen" onClick={() => setFile(null)}><Icon name="x" size={16} /></button></div>
      ) : <>
        <Dropzone camera accept={ACCEPT} onFiles={(x) => pick(x[0])} label="LV hier ablegen oder antippen" hint="PDF, Excel, GAEB, Word oder Foto" />
        {TEST && <button type="button" className="btn" onClick={async () => pick(await globalThis.emcaTest.beispielLv())}><Icon name="file" /> Kein LV zur Hand? Beispiel-LV verwenden</button>}
      </>)}
      {way === 'liste' && <Field label="Ein Material je Zeile, mit Menge"><textarea rows={8} autoFocus value={f.text} onChange={set('text')} placeholder={'80 m² Betonpflaster 20/10/8 grau\n40 m Randstein 8/20/100\n6 t Splitt 2/5'} /></Field>}
      {way === 'auftrag' && <Field label="Was soll gemacht werden?"><textarea rows={8} autoFocus value={f.text} onChange={set('text')} placeholder={'Altes Pflaster aufnehmen und entsorgen, ca. 80 m²\nneu pflastern mit Betonstein grau\nMaterial wird gestellt'} /></Field>}
      {way === 'masse' && <div className="callout">Sie geben Länge, Breite und Aufbau ein. Emca rechnet Steine, Bettung, Fugenmaterial und Beton aus und schreibt daraus Ihr LV.</div>}
      <Field label="Name des Bauvorhabens"><input value={f.name} onChange={set('name')} placeholder="z. B. Hofeinfahrt Familie Berger" /></Field>
      <Field label="Baustelle / Lieferort (optional)"><input value={f.site} onChange={set('site')} placeholder="Straße, Ort" autoComplete="street-address" /></Field>
      <button className="btn primary big-cta" disabled={!ready || busy}>{busy ? 'LV wird gelesen …' : way === 'masse' ? 'Weiter zum Rechner' : way === 'auftrag' ? 'Weiter' : 'LV einlesen'} <Icon name="arrow" /></button>
      {data && way === 'datei' && <p className="muted small">{data.ai ? 'Die KI liest Ihr LV aus. Bitte prüfen Sie die Mengen im nächsten Schritt.' : 'Emca erkennt die Positionen mit festen Regeln. Fotos und Scans lassen sich hier zurzeit nicht automatisch lesen.'}</p>}
    </form>
  );
}
