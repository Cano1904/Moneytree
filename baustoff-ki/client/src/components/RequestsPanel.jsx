// Lieferanten: fehlende Preise mit einem Klick anfragen, Antworten einlesen
import { useEffect, useState } from 'react';
import { api, docUrl } from '../api.js';
import { Link } from 'react-router-dom';
import { Badge, Dropzone, Field, Menu, Modal, NumInput, useAction, useAsk, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';
import { RequestView } from './RequestDialog.jsx';
import { REQUEST_STATUS, requestStatusLabel } from '../../../shared/status.js';
import { fmtDate, fmtNum, fmtQty } from '../../../shared/format.js';

export default function RequestsPanel({ projectId, onChange, goPrices }) {
  const reqs = useLoad(`/requests?project_id=${projectId}`, [projectId]);
  const proj = useLoad(`/projects/${projectId}`, [projectId]);
  const suppliers = useLoad('/suppliers');
  const [lvData, setLvData] = useState(null);
  const [openReq, setOpenReq] = useState(null);
  const [quoteFor, setQuoteFor] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const lvIds = proj.data?.lvs.map((l) => l.id).join(',');
  useEffect(() => {
    if (lvIds === undefined) return;
    Promise.all(lvIds.split(',').filter(Boolean).map((i) => api.get(`/lvs/${i}`))).then((all) => setLvData(all.flatMap((x) => x.positions))).catch(() => {});
  }, [lvIds, reqs.data]);
  const refresh = () => { reqs.reload(); proj.reload(); onChange?.(); };
  if (!lvData || !reqs.data) return <div className="card muted">Lade …</div>;
  const missing = lvData.filter((p) => p.pos_type !== 'T' && p.ek === null);
  const toAsk = missing.filter((p) => !p.request_status);
  const noSupplier = toAsk.filter((p) => !p.supplier_id);
  const prepared = reqs.data.filter((r) => r.status === 'vorbereitet');
  const prepare = async () => {
    const r = await run(() => api.post(`/projects/${projectId}/requests/prepare-all`, { assign: true }), (x) => (x.requests.length ? `${x.requests.length} ${x.requests.length === 1 ? 'Anfrage' : 'Anfragen'} vorbereitet – bitte ansehen und senden` : 'Kein passender Lieferant gefunden'));
    if (r) refresh();
  };
  return (
    <div className="stack">
      <div className="card askcard">
        <div className="grow">
          {!lvData.length ? <><h2>Noch keine Positionen</h2><div className="muted">Laden Sie zuerst ein LV hoch.</div></>
            : !missing.length ? <><h2>Alle Preise sind da</h2><div className="muted">Es muss nichts mehr angefragt werden.</div></>
              : toAsk.length ? <><h2>{toAsk.length} {toAsk.length === 1 ? 'Preis fehlt' : 'Preise fehlen'} noch</h2><div className="muted">Emca sortiert die Positionen nach Lieferant und schreibt die Anfragen. Gesendet wird erst, wenn Sie es tun.</div></>
                : <><h2>{prepared.length ? 'Anfragen sind vorbereitet' : 'Alles angefragt'}</h2><div className="muted">{prepared.length ? 'Unten auf „Ansehen & senden“ klicken.' : `${missing.length} ${missing.length === 1 ? 'Preis steht' : 'Preise stehen'} noch aus.`}</div></>}
        </div>
        <div className="row">
          {lvData.length > 0 && <button className={`btn ${toAsk.length || !missing.length ? '' : 'primary'}`} onClick={() => setQuoteFor({})}><Icon name="upload" /> Lieferantenangebot einlesen</button>}
          {toAsk.length > 0 && <button className="btn primary" disabled={busy || !suppliers.data?.length} onClick={prepare}><Icon name="mail" /> Anfragen vorbereiten</button>}
        </div>
      </div>
      {suppliers.data && !suppliers.data.length && <div className="callout warn">Noch keine Lieferanten angelegt. <Link to="/lieferanten">Jetzt Lieferanten anlegen</Link> – mit Warengruppen ordnet Emca sie automatisch zu.</div>}
      {suppliers.data?.length > 0 && noSupplier.length > 0 && reqs.data.length > 0 && <div className="callout warn">Für {noSupplier.length} {noSupplier.length === 1 ? 'Position' : 'Positionen'} ist kein passender Lieferant bekannt: {noSupplier.slice(0, 3).map((p) => p.short_text).join(', ')}{noSupplier.length > 3 ? ' …' : ''}. <button className="btn sm" onClick={goPrices}>Selbst zuordnen</button></div>}
      {reqs.data.map((r) => (
        <div key={r.id} className="card reqcard">
          <div className="grow">
            <div className="row"><b style={{ fontSize: 15 }}>{r.supplier_name}</b><Badge color={r.missing ? REQUEST_STATUS.find((s) => s.id === r.status)?.color : 'green'}>{r.missing || r.status === 'vorbereitet' ? requestStatusLabel(r.status) : 'alle Preise da'}</Badge></div>
            <div className="muted small">{r.items} {r.items === 1 ? 'Position' : 'Positionen'}{r.missing ? ` · ${r.missing} ohne Preis` : ''}{r.sent_at ? ` · angefragt am ${fmtDate(r.sent_at)}` : ''}</div>
          </div>
          <div className="row">
            {r.supplier_phone && <a className="btn" href={`tel:${r.supplier_phone}`} aria-label={`${r.supplier_name} anrufen`}><Icon name="phone" size={16} /><span className="hide-mobile">{r.supplier_phone}</span></a>}
            {r.status === 'vorbereitet' ? <button className="btn primary" onClick={() => setOpenReq(r)}><Icon name="send" size={16} /> Ansehen & senden</button>
              : <>{r.missing > 0 && <button className="btn primary" onClick={() => setQuoteFor({ request_id: r.id, supplier_id: r.supplier_id })}><Icon name="upload" size={16} /> Antwort einlesen</button>}<button className="btn" onClick={() => setOpenReq({ ...r, phone: r.missing > 0 })}>{r.missing ? 'Preise eintippen' : 'Ansehen'}</button></>}
            <Menu title="Weitere Aktionen" className="ghost" items={[
              { label: 'Mail ansehen', icon: 'mail', onClick: () => setOpenReq(r) },
              { label: 'Telefonat erfassen', icon: 'phone', onClick: () => setOpenReq({ ...r, phone: true }) },
              { label: 'Anfrage löschen', icon: 'trash', danger: true, onClick: async () => { if (await ask({ title: 'Anfrage löschen?', text: `${r.supplier_name} · ${r.items} Positionen`, ok: 'Löschen', danger: true })) { await run(() => api.del(`/requests/${r.id}`)); refresh(); } } },
            ]} />
          </div>
        </div>
      ))}
      {proj.data?.quotes?.length > 0 && (
        <details className="card"><summary>Erhaltene Lieferantenangebote ({proj.data.quotes.length})</summary>
          <div className="list" style={{ marginTop: 8 }}>{proj.data.quotes.map((q) => <div key={q.id} className="row between"><span><b>{q.supplier_name}</b> <span className="muted small">{q.source === 'telefon' ? 'Telefon' : q.quote_no ? `Nr. ${q.quote_no}` : ''} · {fmtDate(q.created_at)}{q.valid_until ? ` · gültig bis ${fmtDate(q.valid_until)}` : ''}{q.delivery_time ? ` · Lieferzeit ${q.delivery_time}` : ''}</span></span>{q.document_id && <a className="btn sm" href={docUrl(q.document_id)} target="_blank" rel="noreferrer">Ansehen</a>}</div>)}</div>
        </details>
      )}
      {openReq && <Modal title={`Anfrage an ${openReq.supplier_name}`} wide onClose={() => { setOpenReq(null); refresh(); }}><RequestView id={openReq.id} projectId={projectId} mode={openReq.phone ? 'telefon' : undefined} onDone={() => { setOpenReq(null); refresh(); }} /></Modal>}
      {quoteFor && <QuoteImport projectId={projectId} preset={quoteFor} suppliers={suppliers.data || []} onClose={() => { setQuoteFor(null); refresh(); }} />}
    </div>
  );
}

/** Lieferantenangebot einlesen → Vorschlag prüfen → bestätigen (nichts wird ohne Bestätigung übernommen). */
export function QuoteImport({ projectId, preset, suppliers, onClose }) {
  const [supplierId, setSupplierId] = useState(preset.supplier_id || '');
  const [draft, setDraft] = useState(null);
  const [run, busy] = useAction();
  const analyze = async (files) => {
    const r = await run(() => api.upload(`/projects/${projectId}/quotes/analyze`, files[0], { request_id: preset.request_id, supplier_id: supplierId }));
    if (r) {
      if (!supplierId && r.supplier_id) setSupplierId(r.supplier_id);
      const posById = new Map(r.positions.map((p) => [p.id, p]));
      setDraft({ ...r, distribute_freight: Boolean(r.freight_total), items: r.items.map((i) => ({ ...i, apply: Boolean(i.position_id) && i.price !== null && posById.get(i.position_id)?.ek === null })) });
    }
  };
  const setItem = (k, patch) => setDraft({ ...draft, items: draft.items.map((x, i) => (i === k ? { ...x, ...patch } : x)) });
  const save = async () => {
    const r = await run(() => api.post(`/projects/${projectId}/quotes`, { supplier_id: Number(supplierId), request_id: preset.request_id, document_id: draft.document_id, quote_no: draft.quote_no, valid_until: draft.valid_until, freight_total: draft.freight_total, distribute_freight: draft.distribute_freight, discount_pct: draft.discount_pct, delivery_time: draft.delivery_text, items: draft.items }), (x) => `${x.applied} Preise übernommen`);
    if (r) onClose();
  };
  const posById = draft ? new Map(draft.positions.map((p) => [p.id, p])) : new Map();
  return (
    <Modal title="Lieferantenangebot übernehmen" wide onClose={onClose} footer={draft && <><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" disabled={busy || !supplierId || !draft.items.some((i) => i.price !== null)} onClick={save}>{draft.items.filter((i) => i.apply).length} Preise übernehmen</button></>}>
      <div className="stack">
        <Field label="Lieferant"><select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Bitte wählen …</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        {!draft && <Dropzone camera onFiles={analyze} disabled={busy} accept=".pdf,.xlsx,.csv,.docx,.png,.jpg,.jpeg,.txt" label={busy ? 'Angebot wird ausgelesen …' : 'Angebot (PDF, Excel, Word, Foto) hier ablegen'} hint="Artikel, Preis, Einheit, Fracht, Rabatt, Lieferzeit und Preisbindung werden erkannt – Sie bestätigen vor der Übernahme." />}
        {draft && (
          <>
            {draft.warnings?.map((w) => <div key={w} className="callout warn">{w}</div>)}
            <div className="muted small">Erkannt per {draft.method === 'ki' ? 'KI' : 'Regeln'} · bitte Zuordnung, Preise und Einheiten prüfen. Umrechnungsfaktor: Preis × Faktor = EK je LV-Einheit (z. B. Stückpreis × St/m²).</div>
            <div className="grid g4">
              <Field label="Angebots-Nr."><input value={draft.quote_no || ''} onChange={(e) => setDraft({ ...draft, quote_no: e.target.value })} /></Field>
              <Field label="Preisbindung bis"><input type="date" value={draft.valid_until || ''} onChange={(e) => setDraft({ ...draft, valid_until: e.target.value })} /></Field>
              <Field label="Lieferzeit"><input value={draft.delivery_text || ''} onChange={(e) => setDraft({ ...draft, delivery_text: e.target.value })} /></Field>
              <Field label="Rabatt % (gesamt)"><NumInput className="" value={draft.discount_pct} onCommit={(v) => setDraft({ ...draft, discount_pct: v })} /></Field>
              <Field label="Fracht pauschal €"><NumInput className="" value={draft.freight_total} onCommit={(v) => setDraft({ ...draft, freight_total: v })} /></Field>
              <label className="row" style={{ alignSelf: 'end' }}><input type="checkbox" checked={draft.distribute_freight} onChange={(e) => setDraft({ ...draft, distribute_freight: e.target.checked })} /> Fracht nach Warenwert auf Positionen verteilen</label>
            </div>
            <table className="t"><thead><tr><th>Übern.</th><th>Angebotszeile</th><th className="num">Menge</th><th>ME</th><th className="num">Preis €/ME</th><th className="num">Faktor</th><th>→ LV-Position</th><th>aktueller EK</th></tr></thead><tbody>
              {draft.items.map((it, k) => {
                const pos = posById.get(it.position_id);
                return (
                  <tr key={k} className={it.apply ? 'sel' : ''}>
                    <td><input type="checkbox" checked={it.apply} disabled={!it.position_id} onChange={(e) => setItem(k, { apply: e.target.checked })} /></td>
                    <td>{it.text}{it.notes && <div className="small" style={{ color: 'var(--yellow)' }}>{it.notes}</div>}{it.unit_mismatch && <div className="small" style={{ color: 'var(--red)' }}>Einheit {it.unit} ≠ LV {pos?.unit} – Faktor prüfen</div>}</td>
                    <td className="num">{fmtQty(it.qty)}</td><td>{it.unit}</td>
                    <td className="num"><NumInput value={it.price} onCommit={(v) => setItem(k, { price: v })} /></td>
                    <td className="num"><NumInput value={it.factor} onCommit={(v) => setItem(k, { factor: v ?? 1 })} /></td>
                    <td><select style={{ minHeight: 32, padding: 4 }} value={it.position_id || ''} onChange={(e) => setItem(k, { position_id: e.target.value ? Number(e.target.value) : null, apply: Boolean(e.target.value) })}><option value="">– nicht zuordnen –</option>{draft.positions.map((p) => <option key={p.id} value={p.id}>{p.oz} {p.short_text.slice(0, 50)}</option>)}</select>{it.position_id && <div className="muted small">Treffer {Math.round((it.match_score || 0) * 100)} %</div>}</td>
                    <td>{pos?.ek !== null && pos?.ek !== undefined ? `${fmtNum(pos.ek)} €` : '–'}</td>
                  </tr>
                );
              })}
            </tbody></table>
            <button className="btn sm" onClick={() => setDraft({ ...draft, items: [...draft.items, { text: 'Manuelle Zeile', price: null, factor: 1, apply: false, position_id: null }] })}>Zeile</button>
          </>
        )}
      </div>
    </Modal>
  );
}
