// LV bearbeiten: eine Summenleiste, Filter und die Preistabelle. Alles Seltene steckt im Menü „Mehr“.
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { api, download, docUrl } from '../api.js';
import { Badge, Dot, Dropzone, Empty, Field, Menu, Modal, NumInput, useAction, useAsk, useIsMobile, useLoad, useToast } from './ui.jsx';
import PositionDrawer from './PositionDrawer.jsx';
import QuickEntry, { hintItem } from './QuickEntry.jsx';
import Icon from './Icon.jsx';
import RequestDialog from './RequestDialog.jsx';
import { LV_ACCEPT } from './NewLv.jsx';
import { fmtDate, fmtEUR, fmtNum, fmtPct, KNOWN_UNITS, parseNum } from '../../../shared/format.js';
import { GROUP_NAMES } from '../../../shared/groups.js';
import { POS_TYPES } from '../../../shared/pricing.js';

export function LvUpload({ projectId, onDone, onEmpty }) {
  const [run, busy] = useAction();
  const ai = useLoad('/ai/status');
  const [result, setResult] = useState(null);
  const up = async (files) => {
    const r = await run(() => api.upload(`/projects/${projectId}/lvs/upload`, files[0], { useAi: 'true' }), (x) => `${x.count} Positionen erkannt`);
    if (r) { setResult(r); if (!r.info.warnings?.length) onDone(r); }
  };
  if (result) {
    return (
      <div className="card stack">
        <h2>{result.count} Positionen erkannt</h2>
        <div className="callout warn"><b>Bitte prüfen:</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{result.info.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
        <button className="btn primary" onClick={() => onDone(result)}>Zum LV <Icon name="arrow" /></button>
      </div>
    );
  }
  return (
    <div className="card stack">
      <Dropzone camera onFiles={up} disabled={busy} accept={LV_ACCEPT} label={busy ? 'LV wird gelesen …' : 'LV hier ablegen oder antippen'} hint="PDF, Excel, GAEB, Word oder Foto – das Original bleibt unverändert gespeichert" />
      {ai.data && !ai.data.enabled && <div className="muted small">Fotos und eingescannte LVs können erst gelesen werden, wenn unter Einstellungen die KI eingerichtet ist. PDF, Excel, GAEB und Word funktionieren auch ohne.</div>}
      {onEmpty && <div className="row" style={{ justifyContent: 'center' }}><button className="btn ghost" onClick={onEmpty}>Ohne Datei: Positionen selbst eintippen</button></div>}
    </div>
  );
}

const FILTERS = [['', 'Alle', () => true], ['offen', 'Preis fehlt', (p) => p.pos_type !== 'T' && p.calc.total === null], ['pruefen', 'Prüfen', (p) => ['pruefen', 'marge'].includes(p.state.id)]];

export default function LvWorkspace({ lvId, onChange, onDeleted, onUploadMore, onSupplier }) {
  const { data, setData, reload } = useLoad(`/lvs/${lvId}`, [lvId]);
  const suppliers = useLoad('/suppliers');
  const hintList = useLoad(`/lvs/${lvId}/price-hints`, [lvId]);
  const [sel, setSel] = useState(new Set());
  const [flash, setFlash] = useState(new Set());
  const [state, setState] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [reqFor, setReqFor] = useState(null);
  const [dialog, setDialog] = useState(null); // 'aufschlag' | 'preise' | 'hinweise'
  const [bulkMk, setBulkMk] = useState('');
  const lastClick = useRef(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const toast = useToast();
  const isMobile = useIsMobile();
  const [table, setTable] = useState(false);

  const positions = data?.positions || [];
  const hints = useMemo(() => new Map((hintList.data || []).map((h) => [h.position_id, h])), [hintList.data]);
  // Beim Filtern „Preis fehlt“ bleiben gerade bepreiste Zeilen stehen, bis der Filter neu gewählt wird (sonst springt die Liste beim Tippen)
  const [frozen, setFrozen] = useState(null);
  const chooseState = (id) => { setState(id); setFrozen(id ? new Set(positions.filter(FILTERS.find((f) => f[0] === id)[2]).map((p) => p.id)) : null); };
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return positions.filter((p) => (!frozen || frozen.has(p.id)) && (!t || `${p.oz} ${p.short_text} ${p.long_text} ${p.group_name} ${p.supplier_name}`.toLowerCase().includes(t)));
  }, [positions, frozen, q]);

  const doFlash = (ids) => { setFlash(new Set(ids)); setTimeout(() => setFlash(new Set()), 1700); };
  const refresh = useCallback(async () => { await reload(); onChange?.(); }, [reload, onChange]);
  const patchPos = useCallback(async (id, body) => {
    const updated = await run(() => api.patch(`/positions/${id}`, body));
    if (updated) {
      setData((d) => ({ ...d, positions: d.positions.map((p) => (p.id === id ? { ...p, ...updated } : p)) }));
      refresh();
    }
  }, [run, setData, refresh]);
  const toggle = useCallback((id, e) => {
    const from = lastClick.current;
    const range = e?.shiftKey && from !== null;
    setSel((s) => {
      const n = new Set(s);
      if (range) {
        const ids = visible.map((p) => p.id);
        const [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y);
        ids.slice(Math.max(a, 0), b + 1).forEach((x) => n.add(x));
      } else if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
    lastClick.current = id;
  }, [visible]);

  if (!data) return <div className="muted">Lade LV …</div>;
  const { lv, totals, project } = data;
  const applyBulk = async (set, label) => {
    const r = await run(() => api.post(`/lvs/${lvId}/bulk`, { ids: [...sel], set }));
    if (r) { toast(`${r.changed.length} Positionen: ${label}`, 'ok'); doFlash(r.changed); setSel(new Set()); setBulkMk(''); refresh(); }
  };
  const exp = (kind, ext) => run(() => download(`/lvs/${lvId}/export/${kind}`, `export.${ext}`), 'Datei heruntergeladen');
  const idx = open ? visible.findIndex((p) => p.id === open) : -1;
  const openHints = [...hints.values()].filter((h) => positions.find((p) => p.id === h.position_id)?.ek === null);
  const count = (id) => positions.filter(FILTERS.find((f) => f[0] === id)[2]).length;
  const addPos = async () => { const r = await run(() => api.post(`/lvs/${lvId}/positions`, { short_text: 'Neue Position' })); if (r) { chooseState(''); setQ(''); await refresh(); setOpen(r.id); } };
  const lowMargin = totals.margin_pct !== null && totals.margin_pct < data.minMargin;
  const menu = [
    { head: 'Bearbeiten' },
    { label: 'Position hinzufügen', icon: 'plus', onClick: addPos },
    { label: 'Weiteres LV hochladen', icon: 'upload', onClick: onUploadMore },
    { label: 'LV auf Fehler prüfen', icon: 'check', onClick: async () => { const r = await run(() => api.post(`/lvs/${lvId}/check`), (x) => (x.flagged ? `${x.flagged} Position(en) bitte prüfen` : 'Keine Auffälligkeiten gefunden')); if (r) { await refresh(); if (r.flagged) chooseState('pruefen'); } } },
    isMobile ? { label: 'Mehrere auswählen', icon: 'list', onClick: () => { setSel(new Set(visible.slice(0, 1).map((p) => p.id))); toast('Weitere Positionen antippen', 'info'); } }
      : { label: table ? 'Einfache Ansicht' : 'Ansicht mit allen Spalten', icon: 'list', onClick: () => setTable(!table) },
    { head: 'Herunterladen' },
    { label: 'LV mit Preisen (PDF)', icon: 'download', onClick: () => exp('pdf', 'pdf') },
    lv.format === 'pdf' && lv.meta?.hasText && { label: 'Original-PDF mit Preisen', icon: 'download', onClick: () => exp('overlay', 'pdf') },
    { label: lv.format === 'excel' ? 'Original-Excel mit Preisen' : 'LV mit Preisen (Excel)', icon: 'download', onClick: () => exp('xlsx', 'xlsx') },
    lv.format === 'gaeb-xml' && { label: 'GAEB X84 (Angebotsabgabe)', icon: 'download', onClick: () => exp('gaeb', 'x84') },
    { label: 'Interne Kalkulation (Excel)', icon: 'lock', hint: 'mit Einkaufspreisen – nicht für Kunden', onClick: () => exp('kalkulation', 'xlsx') },
    data.source && { label: 'Original ansehen', icon: 'file', href: docUrl(data.source.id) },
    { head: 'LV' },
    { label: 'LV löschen', icon: 'trash', danger: true, onClick: async () => { if (await ask({ title: `„${lv.name}“ löschen?`, text: 'Alle eingetragenen Preise dieses LVs gehen verloren. Die Originaldatei bleibt in den Unterlagen.', ok: 'Löschen', danger: true })) { await run(() => api.del(`/lvs/${lvId}`), 'LV gelöscht'); onDeleted?.(); } } },
  ];

  let lastTitle = null;
  return (
    <div className="stack lvwork">
      <div className="sumbar">
        <div className="sum-main"><span>Angebot netto</span><b>{fmtEUR(totals.net)}</b></div>
        <div className="sum-prog">
          <span>{totals.missing ? <><b>{totals.priced}</b> von {totals.count} Preisen</> : <><Icon name="check" size={15} /> Alle Preise da</>}</span>
          <div className="progress"><i style={{ width: `${totals.count ? (totals.priced / totals.count) * 100 : 0}%` }} /></div>
        </div>
        <div className="sum-item hide-mobile"><span>Gewinn (Marge)</span><b style={{ color: lowMargin ? 'var(--red)' : undefined }}>{fmtEUR(totals.db)} · {fmtPct(totals.margin_pct)}</b></div>
        <div className="sum-actions">
          <button className="btn" onClick={() => setDialog('aufschlag')}><Icon name="percent" size={16} /> Aufschlag {fmtNum(lv.global_markup, lv.global_markup % 1 ? 1 : 0)} %</button>
          <Menu label={isMobile ? undefined : 'Mehr'} title="Mehr" items={menu} />
        </div>
      </div>

      <div className="filterbar">
        <div className="row" style={{ gap: 6 }}>
          {FILTERS.map(([id, label]) => { const n = id ? count(id) : positions.length; return (!id || n > 0 || state === id) && <button key={id} className={`pill ${state === id ? 'on' : ''} ${id === 'pruefen' && n ? 'red' : ''}`} onClick={() => chooseState(id)}>{label} {n}</button>; })}
          {(lv.issues || []).length > 0 && <button className="pill" onClick={() => setDialog('hinweise')}><Icon name="info" size={14} /> {lv.issues.length} {lv.issues.length === 1 ? 'Hinweis' : 'Hinweise'}</button>}
        </div>
        <span className="grow" />
        {openHints.length > 0 && <button className="btn sm soft" onClick={() => setDialog('preise')}><Icon name="bolt" size={15} /> {openHints.length} {openHints.length === 1 ? 'bekannten Preis' : 'bekannte Preise'} übernehmen</button>}
        {totals.missing > 0 && <button className="btn sm" onClick={onSupplier}><Icon name="mail" size={15} /> Fehlende anfragen</button>}
        {positions.length > 8 && <input className="lvsearch" type="search" placeholder="Position suchen" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>

      {!visible.length ? <div className="card"><Empty>{positions.length ? <>{state === 'offen' ? 'Alle Preise sind eingetragen.' : 'Keine passenden Positionen.'} <button className="btn sm" onClick={() => { chooseState(''); setQ(''); }}>Alle anzeigen</button></> : <>Noch keine Positionen.<br /><button className="btn primary" style={{ marginTop: 12 }} onClick={addPos}><Icon name="plus" /> Erste Position anlegen</button></>}</Empty></div>
        : isMobile || !table ? (
          <QuickEntry lvId={lvId} positions={visible} minMargin={data.minMargin} hints={hints} selected={sel} toggle={toggle} selectAll={(ids) => setSel(new Set(ids))} onOpen={setOpen} onSaved={refresh} />
        ) : (
          <div className="tablewrap">
            <table className="t">
              <thead><tr>
                <th><input type="checkbox" aria-label="Alle auswählen" checked={visible.every((p) => sel.has(p.id))} onChange={(e) => setSel(e.target.checked ? new Set(visible.map((p) => p.id)) : new Set())} /></th>
                <th>Pos.</th><th style={{ minWidth: 220 }}>Beschreibung</th><th className="num">Menge</th><th>Einh.</th><th>Produkt / Gruppe</th><th>Lieferant</th>
                <th className="num">EK</th><th className="num">Aufschl. %</th><th className="num">VK</th><th className="num">Gesamt</th><th>Status</th>
              </tr></thead>
              <tbody>
                {visible.map((p) => {
                  const title = p.title_path !== lastTitle && p.title_path ? <tr key={`t${p.id}`} className="title"><td colSpan={12}>{p.title_path}</td></tr> : null;
                  lastTitle = p.title_path;
                  return [title, <Row key={p.id} p={p} selected={sel.has(p.id)} flash={flash.has(p.id)} toggle={toggle} onOpen={setOpen} patchPos={patchPos} suppliers={suppliers.data || []} />];
                })}
              </tbody>
            </table>
          </div>
        )}
      {!isMobile && !table && visible.length > 0 && <div className="muted small"><span className="kbd">Enter</span> springt zur nächsten Position · Preisspalte aus Excel mit <span className="kbd">Strg</span> <span className="kbd">V</span> einfügen · alles wird automatisch gespeichert</div>}

      {sel.size > 0 && (
        <div className="selbar" role="toolbar" aria-label="Auswahl bearbeiten">
          <b>{sel.size} ausgewählt</b>
          <form className="row" style={{ flexWrap: 'nowrap', gap: 4 }} onSubmit={(e) => { e.preventDefault(); const n = parseNum(bulkMk); if (n !== null) applyBulk({ markup_pct: n }, `Aufschlag ${fmtNum(n, 1)} %`); }}>
            <input style={{ width: 96 }} placeholder="Aufschlag %" value={bulkMk} onChange={(e) => setBulkMk(e.target.value)} inputMode="decimal" />{bulkMk !== '' && <button className="btn primary" disabled={busy || parseNum(bulkMk) === null}>Setzen</button>}
          </form>
          <select aria-label="Lieferant zuordnen" value="" onChange={(e) => applyBulk({ supplier_id: Number(e.target.value) }, 'Lieferant zugeordnet')}><option value="">Lieferant zuordnen</option>{(suppliers.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select className="hide-mobile" aria-label="Warengruppe setzen" value="" onChange={(e) => applyBulk({ group_name: e.target.value }, `Warengruppe ${e.target.value}`)}><option value="">Warengruppe setzen</option>{GROUP_NAMES.map((g) => <option key={g}>{g}</option>)}</select>
          <button className="btn" onClick={() => setReqFor(positions.filter((p) => sel.has(p.id) && p.pos_type !== 'T'))}><Icon name="mail" size={16} /> Preis anfragen</button>
          <button className="btn ghost" aria-label="Auswahl aufheben" onClick={() => setSel(new Set())}><Icon name="x" /></button>
        </div>
      )}

      {open && <PositionDrawer id={open} mode={project.mode} suppliers={suppliers.data || []} onClose={() => setOpen(null)} onChanged={refresh}
        onPrev={idx > 0 ? () => setOpen(visible[idx - 1].id) : null} onNext={idx >= 0 && idx < visible.length - 1 ? () => setOpen(visible[idx + 1].id) : null} onRequest={(pos) => setReqFor([pos])} />}
      {reqFor && <RequestDialog projectId={project.id} positions={reqFor} suppliers={suppliers.data || []} onClose={() => { setReqFor(null); setSel(new Set()); refresh(); }} />}
      {dialog === 'aufschlag' && <MarkupDialog data={data} onClose={() => setDialog(null)} onDone={(ids) => { setDialog(null); doFlash(ids); refresh(); }} />}
      {dialog === 'preise' && <HintsDialog lvId={lvId} hints={openHints} onClose={() => setDialog(null)} onDone={() => { setDialog(null); refresh(); }} />}
      {dialog === 'hinweise' && (
        <Modal title="Fehlt etwas im LV?" onClose={() => setDialog(null)} footer={<><button className="btn" onClick={() => setDialog(null)}>Schließen</button><button className="btn primary" onClick={() => { setDialog(null); addPos(); }}><Icon name="plus" /> Position ergänzen</button></>}>
          <p className="muted" style={{ marginTop: 0 }}>Emca hat mögliches Zubehör gefunden, das im LV nicht vorkommt. Das sind nur Hinweise – es wird nichts automatisch ergänzt.</p>
          <div className="list">{lv.issues.map((i) => <div key={i.key}>{i.msg.replace('Fehlendes Zubehör? ', '')}</div>)}</div>
        </Modal>
      )}
    </div>
  );
}

/** Aufschlag für alles oder je Warengruppe, plus Mindestmarge – in einem Dialog. */
function MarkupDialog({ data, onClose, onDone }) {
  const { lv, positions } = data;
  const priced = positions.filter((p) => p.pos_type !== 'T');
  const groups = [...new Set(priced.map((p) => p.group_name).filter(Boolean))];
  const groupSet = Object.fromEntries((data.calculations || []).filter((c) => c.scope === 'gruppe').map((c) => [c.group_name, c.markup_pct]));
  const [all, setAll] = useState(fmtIn(lv.global_markup));
  const [grp, setGrp] = useState(Object.fromEntries(groups.map((g) => [g, fmtIn(groupSet[g])])));
  const [min, setMin] = useState(fmtIn(lv.min_margin));
  const [overwrite, setOverwrite] = useState(false);
  const [run, busy] = useAction();
  const toast = useToast();
  const manual = priced.filter((p) => p.markup_source === 'manuell').length;
  const save = async (e) => {
    e?.preventDefault();
    const fields = [['Alle Positionen', all], ['Mindestmarge', min], ...Object.entries(grp)];
    const bad = fields.find(([, v]) => String(v).trim() !== '' && parseNum(String(v)) === null);
    if (bad) return toast(`${bad[0]}: „${bad[1]}“ ist keine Zahl`, 'err');
    const num = (v) => (String(v).trim() === '' ? null : parseNum(String(v)));
    await run(async () => {
      const changed = new Set();
      const post = async (body) => (await api.post(`/lvs/${lv.id}/markup`, { ...body, overwriteManual: overwrite })).changed.forEach((x) => changed.add(x));
      if (num(min) !== (lv.min_margin ?? null)) await api.patch(`/lvs/${lv.id}`, { min_margin: num(min) });
      if (num(all) !== null && (num(all) !== lv.global_markup || overwrite)) await post({ scope: 'global', markup_pct: num(all) });
      for (const g of groups) if (num(grp[g]) !== null && (num(grp[g]) !== (groupSet[g] ?? null) || overwrite)) await post({ scope: 'gruppe', group_name: g, markup_pct: num(grp[g]) });
      return changed;
    }, (c) => (c.size ? `Aufschlag bei ${c.size} Positionen geändert` : 'Gespeichert')).then((c) => c && onDone([...c]));
    return undefined;
  };
  return (
    <Modal title="Aufschlag" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" disabled={busy} onClick={save}>Übernehmen</button></>}>
      <form className="stack" onSubmit={save}>
        <Field label="Für alle Positionen"><div className="pct"><input autoFocus inputMode="decimal" value={all} onChange={(e) => setAll(e.target.value)} onFocus={(e) => e.target.select()} /><span>%</span></div></Field>
        {groups.length > 0 && <div>
          <div className="muted small" style={{ marginBottom: 6 }}>Abweichend je Warengruppe (leer = wie oben)</div>
          <div className="mkgrid">{groups.map((g) => <label key={g}><span>{g}</span><div className="pct"><input inputMode="decimal" value={grp[g]} placeholder={all} onChange={(e) => setGrp({ ...grp, [g]: e.target.value })} /><span>%</span></div></label>)}</div>
        </div>}
        <Field label="Warnen, wenn die Marge kleiner ist als"><div className="pct"><input inputMode="decimal" value={min} placeholder={fmtIn(data.minMargin)} onChange={(e) => setMin(e.target.value)} /><span>%</span></div></Field>
        {manual > 0 && <label className="row"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Auch die {manual} von Hand gesetzten Aufschläge überschreiben</label>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
const fmtIn = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

/** Letzte bekannte Einkaufspreise gesammelt übernehmen – der Benutzer hakt ab, was passt. */
function HintsDialog({ lvId, hints, onClose, onDone }) {
  const old = (h) => Date.now() - new Date(h.date) > 365 * 864e5;
  const [on, setOn] = useState(new Set(hints.filter((h) => !old(h)).map((h) => h.position_id)));
  const [run, busy] = useAction();
  const flip = (id) => { const n = new Set(on); if (n.has(id)) n.delete(id); else n.add(id); setOn(n); };
  const save = async () => {
    const items = hints.filter((h) => on.has(h.position_id)).map(hintItem);
    if (await run(() => api.post(`/lvs/${lvId}/quick`, { items }), `${items.length} Preise übernommen`)) onDone();
  };
  return (
    <Modal title="Bekannte Preise übernehmen" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" disabled={busy || !on.size} onClick={save}>{on.size} {on.size === 1 ? 'Preis' : 'Preise'} übernehmen</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Aus Ihren letzten Einkäufen und den Preislisten Ihrer Lieferanten. Bitte prüfen, ob Artikel und Preis passen.</p>
      <div className="hintlist">{hints.map((h) => (
        <label key={h.position_id}>
          <input type="checkbox" checked={on.has(h.position_id)} onChange={() => flip(h.position_id)} />
          <span className="grow"><b>{h.short_text}</b><small>{h.list ? 'Preisliste vom ' : 'zuletzt '}{fmtDate(h.date)}{h.supplier_name ? ` · ${h.supplier_name}` : ''}{h.project_name ? ` · ${h.project_name}` : ''}{h.list ? ` · ${h.article_no ? `${h.article_no} ` : ''}${h.text}` : ''}</small>{old(h) && <Badge color="yellow">älter als 1 Jahr</Badge>}</span>
          <b className="nowrap">{fmtNum(h.price)} € / {h.unit}</b>
        </label>
      ))}</div>
    </Modal>
  );
}

const Row = memo(function Row({ p, selected, flash, toggle, onOpen, patchPos, suppliers }) {
  const c = p.calc;
  const openFlags = (p.flags || []).filter((f) => !f.resolved && f.severity !== 'info');
  const text = p.pos_type === 'T';
  return (
    <tr className={`click ${selected ? 'sel' : ''} ${flash ? 'flash' : ''}`} onClick={() => onOpen(p.id)}>
      <td onClick={(e) => { e.stopPropagation(); toggle(p.id, e); }}><input type="checkbox" checked={selected} readOnly /></td>
      <td className="nowrap"><Dot color={p.state.color} title={p.state.label} /> {p.oz}</td>
      <td>
        <div style={{ fontWeight: 600 }}>{p.short_text}</div>
        <div className="muted small">{p.pos_type !== 'N' && <Badge color="gray">{POS_TYPES[p.pos_type]}</Badge>} {openFlags.length > 0 && <span style={{ color: 'var(--red)' }}>{openFlags[0].msg}{openFlags.length > 1 ? ` (+${openFlags.length - 1})` : ''}</span>}{p.confidence !== null && p.confidence < 0.6 && <span> · Erkennung unsicher</span>}</div>
      </td>
      <td className="num" onClick={(e) => e.stopPropagation()}>{text ? '' : <NumInput value={p.qty} onCommit={(v) => patchPos(p.id, { qty: v })} />}</td>
      <td onClick={(e) => e.stopPropagation()}>{text ? '' : <select className="cell" style={{ minHeight: 30, padding: '2px 4px', width: 70 }} value={p.unit || ''} onChange={(e) => patchPos(p.id, { unit: e.target.value || null })}><option value="">?</option>{[...new Set([...KNOWN_UNITS, p.unit].filter(Boolean))].map((u) => <option key={u}>{u}</option>)}</select>}</td>
      <td className="small">{p.product_name || <span className="muted">{p.group_name || '–'}</span>}</td>
      <td onClick={(e) => e.stopPropagation()}>{text ? '' : <select className="cell" style={{ minHeight: 30, padding: '2px 4px', width: 130, textAlign: 'left' }} value={p.supplier_id || ''} onChange={(e) => patchPos(p.id, { supplier_id: e.target.value ? Number(e.target.value) : null })}><option value="">–</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</td>
      <td className="num" onClick={(e) => e.stopPropagation()}>{text ? '' : <NumInput value={p.ek} onCommit={(v) => patchPos(p.id, { ek: v })} placeholder="EK" title={p.price_source ? `Quelle: ${p.price_source}${p.discount_pct ? `, Rabatt ${p.discount_pct} %` : ''}${p.freight ? `, Fracht ${fmtNum(p.freight, 2)}/ME` : ''}` : ''} />}</td>
      <td className="num" onClick={(e) => e.stopPropagation()}>{text ? '' : <><NumInput value={p.markup_pct} onCommit={(v) => patchPos(p.id, { markup_pct: v })} /><div className="muted" style={{ fontSize: 10 }}>{p.markup_source}</div></>}</td>
      <td className="num">{c.vk !== null ? fmtNum(c.vk) : ''}{p.vk_override !== null && p.vk_override !== undefined && <div className="muted" style={{ fontSize: 10 }}>fix</div>}</td>
      <td className="num"><b>{c.total !== null ? fmtNum(c.total) : ''}</b>{c.margin_pct !== null && <div style={{ fontSize: 11, color: c.below_min ? 'var(--red)' : 'var(--muted)' }}>{fmtPct(c.margin_pct)}</div>}</td>
      <td><Badge color={p.state.color}>{p.state.label}</Badge></td>
    </tr>
  );
});
