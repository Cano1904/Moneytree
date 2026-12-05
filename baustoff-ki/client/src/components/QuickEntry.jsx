// Schnellerfassung: Preise Position für Position per Tastatur eintragen, Excel-Spalten einfügen, Angebotstext je Position
import { useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Badge, useToast } from './ui.jsx';
import Icon from './Icon.jsx';
import { calcPosition } from '../../../shared/pricing.js';
import { fmtNum, fmtQty, parseNum } from '../../../shared/format.js';

const COLS = ['ek', 'markup_pct', 'offer_note'];
const show = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export default function QuickEntry({ lvId, positions, minMargin, onSaved }) {
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [edits, setEdits] = useState({});
  const [active, setActive] = useState(null);
  const refs = useRef({});
  const toast = useToast();
  const rows = useMemo(() => positions.filter((p) => p.pos_type !== 'T' && (!onlyOpen || p.ek === null || edits[p.id]?.ek !== undefined)), [positions, onlyOpen, edits]);
  const priceable = positions.filter((p) => p.pos_type !== 'T');
  const done = priceable.filter((p) => p.ek !== null).length;

  const val = (p, k) => (edits[p.id]?.[k] !== undefined ? edits[p.id][k] : k === 'offer_note' ? p.offer_note || '' : show(p[k]));
  const setVal = (p, k, v) => setEdits((e) => ({ ...e, [p.id]: { ...e[p.id], [k]: v } }));
  const merged = (p) => {
    const e = edits[p.id] || {};
    return { ...p, ek: e.ek !== undefined ? parseNum(e.ek) : p.ek, markup_pct: e.markup_pct !== undefined ? parseNum(e.markup_pct) : p.markup_pct };
  };

  const save = async (items) => {
    const clean = items.filter((i) => Object.keys(i).length > 1);
    if (!clean.length) return;
    try {
      await api.post(`/lvs/${lvId}/quick`, { items: clean });
      setEdits((e) => { const n = { ...e }; for (const i of clean) delete n[i.id]; return n; });
      onSaved?.();
    } catch (err) { toast(err.message, 'err'); }
  };
  const commitRow = (p) => {
    const e = edits[p.id];
    if (!e) return;
    const item = { id: p.id };
    if (e.ek !== undefined) { const n = e.ek.trim() === '' ? null : parseNum(e.ek); if (e.ek.trim() !== '' && n === null) { toast(`Pos. ${p.oz}: „${e.ek}“ ist keine Zahl`, 'err'); return; } if (n !== p.ek) item.ek = n; }
    if (e.markup_pct !== undefined) { const n = e.markup_pct.trim() === '' ? null : parseNum(e.markup_pct); if (n !== p.markup_pct) item.markup_pct = n; }
    if (e.offer_note !== undefined && e.offer_note !== (p.offer_note || '')) item.offer_note = e.offer_note;
    if (Object.keys(item).length === 1) { setEdits((x) => { const n = { ...x }; delete n[p.id]; return n; }); return; }
    save([item]);
  };
  const focus = (r, c) => { const el = refs.current[`${r}:${c}`]; if (el) { el.focus(); el.select?.(); } };
  const onKey = (e, r, c) => {
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && COLS[c] !== 'offer_note')) { e.preventDefault(); focus(r + 1, c); }
    if (e.key === 'ArrowUp' && COLS[c] !== 'offer_note') { e.preventDefault(); focus(r - 1, c); }
    if (e.key === 'Escape') { setEdits((x) => { const n = { ...x }; delete n[rows[r].id]; return n; }); e.currentTarget.blur(); }
  };
  // Ganze Spalte aus Excel einfügen: Werte werden ab der aktuellen Zeile nach unten verteilt
  const onPaste = (e, r, c) => {
    const text = e.clipboardData.getData('text');
    const lines = text.split(/\r?\n/).map((l) => l.split('\t')[0].trim()).filter((l, i, a) => l !== '' || i < a.length - 1);
    if (lines.length < 2) return;
    e.preventDefault();
    const k = COLS[c];
    const items = [];
    lines.forEach((l, i) => {
      const p = rows[r + i];
      if (!p) return;
      if (k === 'offer_note') items.push({ id: p.id, offer_note: l });
      else { const n = l === '' ? null : parseNum(l); if (l !== '' && n === null) return; items.push({ id: p.id, [k]: n }); }
    });
    save(items);
    toast(`${items.length} Werte eingefügt`, 'ok');
  };

  return (
    <div className="quick">
      <div className="quick-head">
        <div className="grow" style={{ minWidth: 220 }}>
          <div className="row between"><b>Preise erfasst: {done} von {priceable.length}</b><span className="muted small">{priceable.length ? Math.round((done / priceable.length) * 100) : 0} %</span></div>
          <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${priceable.length ? (done / priceable.length) * 100 : 0}%` }} /></div>
        </div>
        <label className="row small"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> nur Positionen ohne Preis</label>
        <span className="muted small hide-mobile"><span className="kbd">Enter</span> nächste Position · <span className="kbd">↑</span><span className="kbd">↓</span> wechseln · Excel-Spalte einfügen mit <span className="kbd">Strg+V</span></span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Pos.</th><th style={{ minWidth: 240 }}>Leistung</th><th className="num">Menge</th><th className="num">EK € / Einh.</th><th className="num">Aufschlag %</th><th className="num">VK</th><th className="num">Gesamt</th><th style={{ minWidth: 220 }}>Text im Angebot (unter der Position)</th></tr></thead>
          <tbody>
            {rows.map((p, r) => {
              const m = merged(p);
              const c = calcPosition(m, minMargin);
              return (
                <tr key={p.id} className={`${m.ek !== null ? 'done' : 'open'} ${active === r ? 'active' : ''}`}>
                  <td className="nowrap muted">{p.oz}</td>
                  <td><b>{p.short_text}</b><div className="muted small">{[p.group_name, p.supplier_name].filter(Boolean).join(' · ')}{p.pos_type !== 'N' && <> · <Badge color="gray">{p.pos_type === 'B' ? 'Bedarf' : 'Alternativ'}</Badge></>}</div></td>
                  <td className="num">{fmtQty(p.qty)} {p.unit}</td>
                  {COLS.map((k, ci) => (
                    k === 'offer_note' ? null : (
                      <td key={k} className="num">
                        <input ref={(el) => { refs.current[`${r}:${ci}`] = el; }} className="q" inputMode="decimal" value={val(p, k)} placeholder={k === 'ek' ? 'EK' : ''}
                          onFocus={(e) => { setActive(r); e.target.select(); }} onChange={(e) => setVal(p, k, e.target.value)} onBlur={() => commitRow(p)} onKeyDown={(e) => onKey(e, r, ci)} onPaste={(e) => onPaste(e, r, ci)} />
                      </td>
                    )
                  ))}
                  <td className="num">{c.vk !== null ? fmtNum(c.vk) : '–'}</td>
                  <td className="num"><b>{c.total !== null ? fmtNum(c.total) : '–'}</b>{c.below_min && <div className="small" style={{ color: 'var(--red)' }}>Marge {fmtNum(c.margin_pct, 1)} %</div>}</td>
                  <td>
                    <input ref={(el) => { refs.current[`${r}:2`] = el; }} className="qn" value={val(p, 'offer_note')} placeholder="z. B. Angeboten: Fabrikat / Artikel …"
                      onFocus={() => setActive(r)} onChange={(e) => setVal(p, 'offer_note', e.target.value)} onBlur={() => commitRow(p)} onKeyDown={(e) => onKey(e, r, 2)} onPaste={(e) => onPaste(e, r, 2)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <div className="empty"><Icon name="check" /> {onlyOpen ? 'Alle Positionen haben einen Preis.' : 'Keine Positionen.'}</div>}
      </div>
    </div>
  );
}
