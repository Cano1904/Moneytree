// Preislisten der Lieferanten: einlesen (Excel, CSV, DATANORM), Vorschau prüfen, übernehmen
import { useState } from 'react';
import { api } from '../api.js';
import { fmtDate, fmtNum } from '../../../shared/format.js';
import { Badge, Dropzone, Empty, Field, Modal, useAction, useAsk, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';

const FORMAT = { excel: 'Excel', csv: 'CSV', datanorm: 'DATANORM' };
export default function PriceLists() {
  const { data, reload } = useLoad('/price-lists');
  const [add, setAdd] = useState(false);
  const [run] = useAction();
  const ask = useAsk();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="listhead"><div><h2>Preislisten</h2><div className="muted small">Daraus schlägt Emca im LV passende Preise vor.</div></div><button className="btn" onClick={() => setAdd(true)}><Icon name="upload" size={16} /> Preisliste einlesen</button></div>
      {data?.map((l) => <div key={l.id} className="suprow"><div className="grow"><b>{l.supplier_name}</b>{l.valid_until && l.valid_until < today && <> <Badge color="yellow">abgelaufen</Badge></>}<small>{l.name} · {l.count.toLocaleString('de-DE')} Artikel · {l.valid_from ? `gültig ab ${fmtDate(l.valid_from)}` : `eingelesen am ${fmtDate(l.created_at)}`}{l.valid_until ? ` bis ${fmtDate(l.valid_until)}` : ''}</small></div>
        <button className="btn ghost" aria-label={`Preisliste ${l.supplier_name} löschen`} onClick={async () => { if (await ask({ title: 'Preisliste löschen?', text: `${l.supplier_name}: ${l.name}. Schon übernommene Preise bleiben.`, ok: 'Löschen', danger: true })) { await run(() => api.del(`/price-lists/${l.id}`)); reload(); } }}><Icon name="trash" size={16} /></button></div>)}
      {data && !data.length && <Empty>Noch keine Preisliste eingelesen.</Empty>}
      {add && <ImportDialog onClose={() => setAdd(false)} onDone={() => { setAdd(false); reload(); }} />}
    </div>
  );
}

function ImportDialog({ onClose, onDone }) {
  const suppliers = useLoad('/suppliers');
  const lists = useLoad('/price-lists');
  const [files, setFiles] = useState(null);
  const [p, setP] = useState(null);
  const [f, setF] = useState({ supplier_id: '', valid_until: '', replace: true });
  const [run, busy] = useAction();
  const preview = async (fs, map) => { const r = await run(() => api.upload('/price-lists', fs, { map: map && JSON.stringify(map) }, 'files')); if (r) { setFiles(fs); setP(r); } };
  const old = (lists.data || []).filter((l) => String(l.supplier_id) === String(f.supplier_id));
  const save = async () => { if (await run(() => api.upload('/price-lists', files, { save: '1', supplier_id: f.supplier_id, valid_until: f.valid_until, replace: old.length && f.replace ? '1' : '', map: p.columns ? JSON.stringify(p.map) : undefined }, 'files'), (r) => `${r.count.toLocaleString('de-DE')} Preise gespeichert`)) onDone(); };
  const KEYS = p?.labels ? Object.entries(p.labels) : [];
  return (
    <Modal wide title="Preisliste einlesen" onClose={onClose} footer={p && <><button className="btn" onClick={() => { setP(null); setFiles(null); }}>Andere Datei</button><button className="btn primary" disabled={busy || !f.supplier_id || !p.count} onClick={save}>{p.count.toLocaleString('de-DE')} Preise übernehmen</button></>}>
      {!p ? <Dropzone multiple disabled={busy} accept=".xlsx,.csv,.zip,.001,.002,.003,.rab,.wrg,.txt,*/*" onFiles={(x) => preview(x)} label={busy ? 'Wird gelesen …' : 'Preisliste hier ablegen oder antippen'} hint="Excel, CSV oder DATANORM 4. Bei DATANORM bitte alle Dateien zusammen oder als ZIP, auch DATANORM.RAB mit Ihren Rabatten." />
        : <div className="stack">
          {p.warnings.map((w) => <div key={w} className="callout warn">{w}</div>)}
          <div className="grid g2">
            <Field label="Von welchem Lieferanten?"><select value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">Bitte wählen …</option>{(suppliers.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Gültig bis (optional)"><input type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></Field>
          </div>
          {p.info?.supplier && <div className="muted small">In der Datei steht: {p.info.supplier}{p.info.valid_from ? `, gültig ab ${fmtDate(p.info.valid_from)}` : ''}</div>}
          {old.length > 0 && <label className="checkline"><input type="checkbox" checked={f.replace} onChange={(e) => setF({ ...f, replace: e.target.checked })} /><span>Ersetzt die bisherige Liste vom {fmtDate(old[0].created_at)}</span></label>}
          {p.columns && <details open={!p.count}><summary>Spalten zuordnen</summary><div className="grid g3" style={{ marginTop: 10 }}>{KEYS.map(([k, l]) => <Field key={k} label={l}><select value={p.map[k] ?? ''} disabled={busy} onChange={(e) => { const map = { ...p.map }; if (e.target.value === '') delete map[k]; else map[k] = Number(e.target.value); preview(files, map); }}><option value="">gibt es nicht</option>{p.columns.map((c) => <option key={c.i} value={c.i}>{c.label}</option>)}</select></Field>)}</div></details>}
          {p.items.length > 0 ? <div><h3>So liest Emca die ersten Zeilen</h3><div className="scrollbox"><table className="t"><thead><tr><th>Artikelnr.</th><th>Bezeichnung</th><th className="num">Preis netto</th></tr></thead><tbody>{p.items.map((i, n) => <tr key={n}><td className="muted">{i.article_no}</td><td>{i.text}</td><td className="num"><b>{fmtNum(i.price)} €</b> / {i.unit || '?'}</td></tr>)}</tbody></table></div><div className="muted small" style={{ marginTop: 8 }}>{FORMAT[p.format]}. Bitte zwei, drei Preise mit der Liste vergleichen: Sind das wirklich Ihre Einkaufspreise und stimmt die Einheit?</div></div>
            : <Empty>Keine Preise gefunden. Bitte oben Bezeichnung und Preis zuordnen.</Empty>}
        </div>}
    </Modal>
  );
}
