// Schritt 1: Positionen prüfen, Mengen ergänzen, fehlendes Material ausrechnen lassen
import { useState } from 'react';
import { api } from '../api.js';
import { Empty, Field, Modal, NumInput, TextInput, useIsMobile } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import CalcForm from '../components/CalcForm.jsx';
import { CALCULATORS } from '../../../shared/calculators.js';
import { classify } from '../../../shared/groups.js';
import { KNOWN_UNITS, fmtDate, fmtEUR, fmtNum, fmtQty, parseNum } from '../../../shared/format.js';

// Hinweise, die nur den Händler betreffen (Warengruppe, Bereich), sieht der Kunde nicht
const INTERNAL = new Set(['group_unknown', 'mode_other', 'unit_group', 'unit_unknown', 'ref_text', 'format_unusual', 'gaeb90']);
export const openFlags = (p) => (p.flags || []).filter((f) => !f.resolved && !INTERNAL.has(f.key));
const mustFix = (f) => ['qty_missing', 'unit_missing'].includes(f.key);
const CALCS = CALCULATORS.filter((c) => c.modes[0] === 'galabau' || c.id === 'beton');
/** Hinweis „Pflaster ohne Bettung“ → passender Rechner, vorbelegt mit der Menge aus dem LV */
const HELP = { acc_pflaster: ['pflaster', 'Pflaster', 'm²', 'flaeche'], acc_platten: ['platten', 'Platten', 'm²', 'flaeche'], acc_bordsteine: ['bordsteine', 'Bordsteine', 'm', 'laenge'], acc_rinnen: ['rinnen', 'Rinnen', 'm', 'laenge'], acc_rohre: ['rohre', 'Rohre', 'm', 'laenge'] };

function CalcDialog({ start, groups, onClose, onAdd }) {
  const [id, setId] = useState(start?.calc || 'pflaster');
  const [pick, setPick] = useState(null);
  const calc = CALCS.find((c) => c.id === id);
  const choose = (res) => setPick(res.results.filter((r) => !r.info && r.qty > 0).map((r) => ({ ...r, on: !groups.has(classify(r.material, 'galabau').group) || !start?.calc })));
  if (pick) {
    const n = pick.filter((x) => x.on).length;
    return (
      <Modal title="Was soll ins LV?" onClose={onClose} footer={<><button className="btn" onClick={() => setPick(null)}>Zurück</button><button className="btn primary" disabled={!n} onClick={() => onAdd(pick.filter((x) => x.on).map((r) => ({ short_text: r.material, qty: r.qty, unit: r.unit, long_text: `Berechnet: ${r.basis}` })))}>{n} {n === 1 ? 'Position' : 'Positionen'} übernehmen</button></>}>
        <div className="hintlist">{pick.map((r, i) => <label key={r.material}><input type="checkbox" checked={r.on} onChange={() => setPick(pick.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))} /><span className="grow"><b>{r.material}</b><small>{r.basis}</small></span><b className="nowrap">{fmtQty(r.qty)} {r.unit}</b></label>)}</div>
        {pick.some((r) => !r.on) && start?.calc && <p className="muted small">Nicht angehakt ist Material, das im LV vermutlich schon steht.</p>}
      </Modal>
    );
  }
  return (
    <Modal wide title="Material berechnen" onClose={onClose}>
      <div className="stack">
        <Field label="Was wird gebaut?"><select value={id} onChange={(e) => setId(e.target.value)}>{CALCS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <CalcForm key={calc.id} calcId={calc.id} initial={start?.calc === id ? start.values : {}} sourceNote="aus Ihrem LV" onAdd={choose} addLabel="Ins LV übernehmen" />
      </div>
    </Modal>
  );
}

function AddRow({ onAdd }) {
  const [f, setF] = useState({ short_text: '', qty: '', unit: 'm²' });
  const ok = f.short_text.trim() && (f.qty === '' || parseNum(f.qty) !== null);
  const add = async (e) => { e.preventDefault(); if (ok && await onAdd([{ short_text: f.short_text, qty: parseNum(f.qty), unit: f.unit }])) { setF({ ...f, short_text: '', qty: '' }); e.target.querySelector?.('input')?.focus(); } };
  return (
    <form className="paddrow" onSubmit={add}>
      <input aria-label="Neue Position" value={f.short_text} onChange={(e) => setF({ ...f, short_text: e.target.value })} placeholder="Position ergänzen, z. B. Rindenmulch" />
      <input aria-label="Menge" inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} placeholder="Menge" />
      <select aria-label="Einheit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{KNOWN_UNITS.map((u) => <option key={u}>{u}</option>)}</select>
      <button className="btn" disabled={!ok}><Icon name="plus" size={16} /> Hinzufügen</button>
    </form>
  );
}

function Row({ p, known, locked, patch, remove, showKnown }) {
  const [open, setOpen] = useState(false);
  const flags = locked ? [] : openFlags(p);
  if (p.pos_type === 'T') return <div className="ppos note"><span className="muted small">{p.short_text}</span></div>;
  const units = p.unit && !KNOWN_UNITS.includes(p.unit) ? [p.unit, ...KNOWN_UNITS] : KNOWN_UNITS;
  return (
    <div className={`ppos ${flags.length ? 'check' : ''} ${showKnown ? 'withknown' : ''}`}>
      <span className="ppos-oz muted small">{p.oz}</span>
      <div className="ppos-text">
        {open && !locked ? <TextInput autoFocus value={p.short_text} aria-label="Bezeichnung" onCommit={(v) => v.trim() && patch(p.id, { short_text: v })} /> : <button type="button" className="poslink" aria-expanded={open} onClick={() => setOpen(!open)}>{p.short_text}</button>}
        {p.pos_type !== 'N' && <span className="muted small"> {p.pos_type === 'B' ? 'Bedarfsposition' : 'Alternativposition'}</span>}
        {open && (locked ? p.long_text && <div className="muted small notetext">{p.long_text}</div> : <TextInput multiline rows={3} value={p.long_text || ''} aria-label="Beschreibung" placeholder="Genauere Beschreibung für die Händler" onCommit={(v) => patch(p.id, { long_text: v })} />)}
        {open && !locked && <button type="button" className="btn sm ghost danger" onClick={() => remove(p)}><Icon name="trash" size={15} /> Position löschen</button>}
        {flags.map((f) => <div key={f.key} className="pflag"><Icon name="alert" size={14} /><span>{f.msg}</span>{!mustFix(f) && <button type="button" onClick={() => patch(p.id, { resolve: f.key })}>Passt so</button>}</div>)}
      </div>
      {locked ? <b className="ppos-qty mono">{p.qty === null ? 'Menge offen' : `${fmtQty(p.qty)} ${p.unit || ''}`}</b> : (
        <div className="ppos-qty">
          <NumInput className={`cell ${p.qty === null ? 'missing' : ''}`} value={p.qty} placeholder="Menge" title={`Menge Pos. ${p.oz || ''}`} onCommit={(v) => patch(p.id, { qty: v })} />
          <select className={p.unit ? '' : 'missing'} aria-label={`Einheit Pos. ${p.oz || ''}`} value={p.unit || ''} onChange={(e) => patch(p.id, { unit: e.target.value })}>{!p.unit && <option value="">Einheit</option>}{units.map((u) => <option key={u}>{u}</option>)}</select>
        </div>
      )}
      {showKnown && <span className="ppos-known small">{known ? <><b className="mono">{known.min === known.max ? fmtNum(known.min) : `${fmtNum(known.min)}–${fmtNum(known.max)}`} €</b><span className="muted"> {fmtDate(known.date)}</span></> : <span className="muted">–</span>}</span>}
    </div>
  );
}

export default function Positions({ q, setData, go, run, openCalc }) {
  const [calc, setCalc] = useState(openCalc && q.status === 'entwurf' && !q.positions.length ? {} : null);
  const [only, setOnly] = useState(false);
  const isMobile = useIsMobile();
  const locked = q.status !== 'entwurf';
  const pos = q.positions;
  const checks = pos.filter((p) => p.pos_type !== 'T' && openFlags(p).length);
  const missing = pos.filter((p) => p.pos_type !== 'T' && p.qty === null).length;
  const patch = async (id, b) => { const r = await run(() => api.patch(`/portal/positions/${id}`, b)); if (r) setData(r); };
  const add = async (items) => { const r = await run(() => api.post(`/portal/requests/${q.id}/positions`, { items }), items.length > 1 ? `${items.length} Positionen übernommen` : undefined); if (r) setData(r); return r; };
  const remove = async (p) => { const r = await run(() => api.del(`/portal/positions/${p.id}`), 'Position gelöscht'); if (r) setData(r); };
  const groups = new Set(pos.map((p) => p.group_name).filter(Boolean));
  const helps = locked ? [] : (q.issues || []).map((i) => ({ msg: i.msg.replace(/^Fehlendes Zubehör\?\s*/, ''), help: HELP[i.key] }));
  const openHelp = ([id, group, unit, field]) => { const sum = pos.filter((p) => p.group_name === group && p.unit === unit && p.pos_type === 'N').reduce((a, p) => a + (p.qty || 0), 0); setCalc({ calc: id, values: sum ? { [field]: sum } : {} }); };
  const counted = pos.filter((p) => p.pos_type === 'N' && p.qty !== null);
  const est = counted.filter((p) => q.known[p.id]);
  const showKnown = est.length > 0;
  const sum = (k) => est.reduce((a, p) => a + q.known[p.id][k] * p.qty, 0);
  const shown = only && checks.length ? checks : pos;
  let last = null;
  return (
    <div className="stack">
      {locked && <div className="callout">Die Positionen stehen fest, weil die Händler damit rechnen. Für andere Mengen im Menü oben „Nochmal anfragen“ wählen.</div>}
      {!locked && pos.length > 0 && (
        <div className="row between">
          <div className="row"><button className={`pill ${!only ? 'on' : ''}`} onClick={() => setOnly(false)}>Alle {pos.filter((p) => p.pos_type !== 'T').length}</button>{checks.length > 0 && <button className={`pill ${only ? 'on' : ''}`} onClick={() => setOnly(true)}>Bitte prüfen {checks.length}</button>}</div>
          <button className="btn" onClick={() => setCalc({})}><Icon name="calc" size={16} /> Material berechnen</button>
        </div>
      )}
      {showKnown && <div className="callout"><b>Richtwert {fmtEUR(sum('min'))}{sum('min') !== sum('max') && ` bis ${fmtEUR(sum('max'))}`} netto</b> für {est.length} von {counted.length} Positionen, aus Angeboten, die Sie früher bekommen haben.</div>}
      <div className="card plist">
        {showKnown && !isMobile && <div className="ppos withknown phdr"><span>Pos.</span><span>Bezeichnung</span><span>Menge</span><span>Früherer Preis</span></div>}
        {shown.map((p) => { const t = p.title_path && p.title_path !== last ? p.title_path : null; last = p.title_path; return [t && <div key={`t${p.id}`} className="ptitle">{t}</div>, <Row key={p.id} p={p} known={q.known[p.id]} showKnown={showKnown} locked={locked} patch={patch} remove={remove} />]; })}
        {!pos.length && <Empty>Noch keine Positionen.<br /><button className="btn primary" style={{ marginTop: 12 }} onClick={() => setCalc({})}><Icon name="calc" /> Material berechnen</button></Empty>}
        {!locked && <AddRow onAdd={add} />}
      </div>
      {helps.length > 0 && (
        <div className="card">
          <h2>Fehlt noch etwas?</h2>
          <div className="list">{helps.map((h) => <div key={h.msg} className="row between"><span>{h.msg}</span>{h.help && <button className="btn sm" onClick={() => openHelp(h.help)}>Ausrechnen</button>}</div>)}</div>
        </div>
      )}
      {!locked && pos.length > 0 && <div className="pnext">{missing > 0 && <span className="grow small">{missing === 1 ? 'Bei 1 Position fehlt die Menge.' : `Bei ${missing} Positionen fehlt die Menge.`}</span>}<button className="btn primary" onClick={() => go('haendler')}>Händler auswählen <Icon name="arrow" /></button></div>}
      {calc && <CalcDialog start={calc.calc ? calc : null} groups={groups} onClose={() => setCalc(null)} onAdd={async (items) => { if (await add(items)) setCalc(null); }} />}
    </div>
  );
}
