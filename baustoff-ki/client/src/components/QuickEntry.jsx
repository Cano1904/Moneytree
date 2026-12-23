// Preise eintragen: Position für Position per Tastatur, Excel-Spalten einfügen, Text je Position.
// Am PC als Tabelle, am Handy als Karten – gleiche Logik.
import { useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Badge, useIsMobile, useToast } from './ui.jsx';
import Icon from './Icon.jsx';
import { calcPosition, POS_TYPES } from '../../../shared/pricing.js';
import { fmtDate, fmtEUR, fmtNum, fmtQty, parseNum } from '../../../shared/format.js';

/** Übernommener Preisvorschlag: aus einer Preisliste oder vom letzten Einkauf. */
export const hintItem = (h) => ({ id: h.position_id, ek: h.price, supplier_id: h.supplier_id, from_history: h.date, from_list: h.list ? 1 : undefined });

const COLS = ['ek', 'markup_pct', 'offer_note'];
/** 2.1 → „2,10“; mehr als zwei Nachkommastellen bleiben sichtbar */
const show = (v, money) => (v === null || v === undefined ? '' : (money && Math.round(v * 100) === v * 100 ? v.toFixed(2) : String(v)).replace('.', ','));

export default function QuickEntry({ lvId, positions, minMargin, hints, selected, toggle, selectAll, onOpen, onSaved }) {
  const [edits, setEdits] = useState({});
  const [active, setActive] = useState(null);
  const [notes, setNotes] = useState(new Set());
  const refs = useRef({});
  const toast = useToast();
  const isMobile = useIsMobile();
  // Texthinweise sind Zwischenzeilen ohne Eingabefelder
  const rows = useMemo(() => positions.filter((p) => p.pos_type !== 'T'), [positions]);
  const rowIndex = useMemo(() => new Map(rows.map((p, i) => [p.id, i])), [rows]);

  const val = (p, k) => (edits[p.id]?.[k] !== undefined ? edits[p.id][k] : k === 'offer_note' ? p.offer_note || '' : show(p[k], k === 'ek'));
  const setVal = (p, k, v) => setEdits((e) => ({ ...e, [p.id]: { ...e[p.id], [k]: v } }));
  const merged = (p) => {
    const e = edits[p.id] || {};
    return { ...p, ek: e.ek !== undefined ? parseNum(e.ek) : p.ek, markup_pct: e.markup_pct !== undefined ? parseNum(e.markup_pct) : p.markup_pct };
  };
  const dropEdits = (id, sent) => setEdits((x) => {
    // nur verwerfen, was seit dem Speichern nicht weiter bearbeitet wurde
    const rest = Object.fromEntries(Object.entries(x[id] || {}).filter(([k, v]) => sent && v !== sent[k]));
    const n = { ...x };
    if (Object.keys(rest).length) n[id] = rest; else delete n[id];
    return n;
  });

  const save = async (items, raw = {}) => {
    const clean = items.filter((i) => Object.keys(i).length > 1);
    if (!clean.length) return;
    try {
      await api.post(`/lvs/${lvId}/quick`, { items: clean });
      await onSaved?.();
      for (const i of clean) dropEdits(i.id, raw[i.id]);
    } catch (err) { toast(`Nicht gespeichert: ${err.message}`, 'err', 7000); }
  };
  const commitRow = (p) => {
    const e = edits[p.id];
    if (!e) return;
    const item = { id: p.id };
    for (const k of ['ek', 'markup_pct']) {
      if (e[k] === undefined) continue;
      const n = e[k].trim() === '' ? null : parseNum(e[k]);
      if (e[k].trim() !== '' && n === null) { toast(`Pos. ${p.oz || ''}: „${e[k]}“ ist keine Zahl`, 'err'); return; }
      if (n !== (p[k] ?? null)) item[k] = n;
    }
    if (e.offer_note !== undefined && e.offer_note !== (p.offer_note || '')) item.offer_note = e.offer_note;
    if (Object.keys(item).length === 1) dropEdits(p.id); else save([item], { [p.id]: e });
  };
  const takeHint = (h) => save([hintItem(h)]);
  const focus = (r, c) => { const el = refs.current[`${r}:${c}`]; if (el) { el.focus(); el.select?.(); } return Boolean(el); };
  const onKey = (e, r, c) => {
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && COLS[c] !== 'offer_note')) { e.preventDefault(); if (!focus(r + 1, c)) e.currentTarget.blur(); }
    if (e.key === 'ArrowUp' && COLS[c] !== 'offer_note') { e.preventDefault(); focus(r - 1, c); }
    if (e.key === 'Escape') dropEdits(rows[r].id);
  };
  // Ganze Spalte aus Excel einfügen: Werte werden ab der aktuellen Zeile nach unten verteilt
  const onPaste = (e, r, c) => {
    const text = e.clipboardData.getData('text');
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/).map((l) => l.split('\t')[0].trim());
    if (lines.length < 2) return;
    e.preventDefault();
    const k = COLS[c];
    const items = [];
    let bad = 0;
    lines.forEach((l, i) => {
      const p = rows[r + i];
      if (!p || l === '') return;
      if (k === 'offer_note') { items.push({ id: p.id, offer_note: l }); return; }
      const n = parseNum(l);
      if (n === null) bad++; else items.push({ id: p.id, [k]: n });
    });
    for (const i of items) dropEdits(i.id);
    save(items);
    toast(`${items.length} Werte eingefügt${bad ? ` · ${bad} Zeile(n) ohne Zahl übersprungen` : ''}`, bad ? 'info' : 'ok');
  };
  const field = (p, r, ci, cls, extra = {}) => (
    <input ref={(el) => { refs.current[`${r}:${ci}`] = el; }} className={cls} value={val(p, COLS[ci])} aria-label={`${extra.name} Pos. ${p.oz || r + 1}`} placeholder={extra.placeholder}
      inputMode={ci < 2 ? 'decimal' : undefined} enterKeyHint="next" autoComplete="off"
      onFocus={(e) => { setActive(p.id); if (ci < 2) e.target.select(); }} onChange={(e) => setVal(p, COLS[ci], e.target.value)} onBlur={() => commitRow(p)} onKeyDown={(e) => onKey(e, r, ci)} onPaste={(e) => onPaste(e, r, ci)} />
  );
  const hintBtn = (p, m) => {
    const h = m.ek === null && hints.get(p.id);
    return h ? <button type="button" className="hint" title={`${h.supplier_name ? `${h.supplier_name}: ` : ''}${h.text}${h.project_name ? ` · ${h.project_name}` : ''}`} onClick={() => takeHint(h)}>{h.list ? 'Preisliste' : 'zuletzt'} <b>{fmtNum(h.price)} €</b> · {fmtDate(h.date)}</button> : null;
  };
  const flagOf = (p) => (p.flags || []).find((f) => !f.resolved && f.severity !== 'info');
  const meta = (p) => <>{p.pos_type !== 'N' && <Badge color="gray">{POS_TYPES[p.pos_type]}</Badge>} {[p.supplier_name || p.group_name].filter(Boolean).join('')}</>;
  const warn = (p) => { const f = flagOf(p); return f && <div className="small posflag"><Icon name="alert" size={13} /> {f.msg}</div>; };

  let last = null;
  const titleOf = (p) => { const t = p.title_path && p.title_path !== last ? p.title_path : null; last = p.title_path; return t; };

  if (isMobile) {
    return (
      <div>
        {positions.map((p) => {
          const title = titleOf(p);
          const head = title && <div key={`t${p.id}`} className="mtitle">{title}</div>;
          if (p.pos_type === 'T') return [head, <div key={p.id} className="muted small" style={{ margin: '4px 4px 10px' }} onClick={() => onOpen(p.id)}>{p.short_text}</div>];
          const r = rowIndex.get(p.id), m = merged(p), c = calcPosition(m, minMargin);
          return [head, (
            <div key={p.id} className={`mcard ${c.total !== null ? 'done' : 'open'} ${selected.has(p.id) ? 'sel' : ''}`}>
              <button type="button" className="mhead" onClick={() => (selected.size ? toggle(p.id) : onOpen(p.id))}>
                <span className="grow"><span className="muted small">{p.oz} · <b>{p.qty === null ? 'Menge fehlt' : `${fmtQty(p.qty)} ${p.unit || ''}`}</b> {meta(p)}</span><b className="mname">{p.short_text}</b></span>
                <span className="right nowrap"><b>{c.total !== null ? fmtEUR(c.total) : ''}</b>{c.vk !== null && <span className="muted small" style={{ display: 'block' }}>VK {fmtNum(c.vk)}</span>}</span>
              </button>
              {warn(p)}
              <div className="mrow">
                <label>Einkauf € / {p.unit || 'Einh.'}{field(p, r, 0, 'cell', { name: 'EK', placeholder: 'Preis' })}</label>
                <label>Aufschlag %{field(p, r, 1, 'cell', { name: 'Aufschlag' })}</label>
                <button type="button" className={`btn textbtn ${val(p, 'offer_note') ? 'soft' : ''}`} disabled={Boolean(val(p, 'offer_note')) || notes.has(p.id)} onClick={() => setNotes(new Set(notes).add(p.id))}><Icon name="edit" size={15} />Text</button>
              </div>
              {hintBtn(p, m)}
              {(val(p, 'offer_note') || notes.has(p.id)) && <div style={{ marginTop: 8 }}>{field(p, r, 2, 'qn', { name: 'Angebotstext', placeholder: 'Text im Angebot, z. B. Fabrikat' })}</div>}
            </div>
          )];
        })}
      </div>
    );
  }
  return (
    <div className="quick">
      <table className="t">
        <thead><tr><th className="cb"><input type="checkbox" aria-label="Alle auswählen" checked={rows.length > 0 && rows.every((p) => selected.has(p.id))} onChange={(e) => selectAll(e.target.checked ? rows.map((p) => p.id) : [])} /></th><th>Pos.</th><th>Leistung</th><th className="num">Menge</th><th className="num">Einkauf €</th><th className="num">Aufschlag %</th><th className="num">Verkauf €</th><th className="note">Text im Angebot</th></tr></thead>
        <tbody>
          {positions.map((p) => {
            const title = titleOf(p);
            const head = title && <tr key={`t${p.id}`} className="title"><td colSpan={8}>{title}</td></tr>;
            if (p.pos_type === 'T') return [head, <tr key={p.id} className="textrow"><td /><td className="muted nowrap">{p.oz}</td><td colSpan={6} className="muted" onClick={() => onOpen(p.id)}>{p.short_text}</td></tr>];
            const r = rowIndex.get(p.id), m = merged(p), c = calcPosition(m, minMargin);
            return [head, (
              <tr key={p.id} className={`${c.total !== null ? 'done' : 'open'} ${active === p.id ? 'active' : ''} ${selected.has(p.id) ? 'sel' : ''}`}>
                <td className="cb" onClick={(e) => toggle(p.id, e)}><input type="checkbox" aria-label={`Pos. ${p.oz} auswählen`} checked={selected.has(p.id)} readOnly /></td>
                <td className="nowrap muted">{p.oz}</td>
                <td><button type="button" className="poslink" onClick={() => onOpen(p.id)} title="Details, Langtext und Lieferantenpreise">{p.short_text}</button><div className="muted small">{meta(p)}</div>{warn(p)}</td>
                <td className="num">{p.qty === null ? <button type="button" className="hint" style={{ color: 'var(--red)' }} onClick={() => onOpen(p.id)}>Menge ergänzen</button> : <>{fmtQty(p.qty)} {p.unit}</>}</td>
                <td className="num">{field(p, r, 0, 'q', { name: 'EK', placeholder: 'Preis' })}<div>{hintBtn(p, m)}</div></td>
                <td className="num">{field(p, r, 1, 'q sm', { name: 'Aufschlag' })}</td>
                <td className="num"><b>{c.total !== null ? fmtNum(c.total) : ''}</b>{c.vk !== null && <div className="muted small">{fmtNum(c.vk)} je {p.unit || 'Einh.'}</div>}{c.below_min && <div className="small" style={{ color: 'var(--red)' }}>nur {fmtNum(c.margin_pct, 1)} % Marge</div>}</td>
                <td className="note">{field(p, r, 2, 'qn', { name: 'Angebotstext', placeholder: 'z. B. Fabrikat' })}</td>
              </tr>
            )];
          })}
        </tbody>
      </table>
    </div>
  );
}
