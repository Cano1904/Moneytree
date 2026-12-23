// Reiter „Auftrag“: Bestellungen je Lieferant, Liefertermine, Lieferscheine, Mängel
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, docUrl, download } from '../api.js';
import { mailto } from '../links.js';
import { ORDER_STATUS, SOLUTIONS, issueLabel, orderLabel } from '../../../shared/order.js';
import { fmtDate, fmtDateTime, fmtEUR, fmtQty } from '../../../shared/format.js';
import { Badge, Field, Menu, Modal, NumInput, copyText, useAction, useAsk, useLoad, useToast } from './ui.jsx';
import Icon from './Icon.jsx';
import { useApp } from '../App.jsx';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const lateText = (o) => (o.delivery_date && o.delivery_date < today() ? 'überfällig' : null);

export default function OrdersPanel({ projectId, onChange }) {
  const { data, setData } = useLoad(`/projects/${projectId}/orders`, [projectId]);
  const { canEk } = useApp();
  const suppliers = useLoad('/suppliers');
  const [run, busy] = useAction();
  const [mail, setMail] = useState(null); // { order, kind }
  const ask = useAsk();
  if (!data) return <div className="muted">Lade …</div>;
  const act = async (fn, msg) => { const r = await run(fn, msg); if (r) { setData(r); onChange?.(); } return r; };
  const n = (x) => `${x} ${x === 1 ? 'Position' : 'Positionen'}`;
  const props = { act, busy, canEk, suppliers: suppliers.data || [], onMail: (order, kind) => setMail({ order, kind }) };
  return (
    <div className="stack">
      {data.unordered > 0 && (canEk ? (
        <div className="nextstep"><Icon name="truck" /><div className="grow"><b>{data.orders.length ? `${n(data.unordered)} noch in keiner Bestellung` : 'Material bestellen'}</b><div className="small">Emca sortiert {n(data.unordered)} nach Lieferanten. Verschickt wird nichts, bevor Sie es freigeben.</div></div><button className="btn primary" disabled={busy} onClick={() => act(() => api.post(`/projects/${projectId}/orders`), 'Bestellungen sind vorbereitet')}>Bestellungen vorbereiten <Icon name="arrow" size={16} /></button></div>
      ) : <div className="callout">Das Büro hat das Material noch nicht bestellt.</div>)}
      {data.done && <div className="callout good row"><Icon name="check" /><b className="grow">Auftrag abgeschlossen am {fmtDate(data.done)}</b><button className="btn sm" disabled={busy} onClick={() => act(() => api.post(`/projects/${projectId}/orders/done`, { done: false }))}>Wieder öffnen</button></div>}
      {data.orders.map((o) => <Order key={o.id} o={o} {...props} />)}
      {data.skipped.length > 0 && canEk && <details className="card"><summary>{n(data.skipped.length)} nicht übernommen (Bedarf, Alternative oder ohne Menge)</summary><div className="list" style={{ marginTop: 8 }}>{data.skipped.map((x) => <div key={x.id}>{x.oz} {x.text}</div>)}</div></details>}
      {!data.done && canEk && <button className="btn ghost" disabled={busy} onClick={async () => { if (await ask({ title: 'Auftrag abschließen?', text: 'Er verschwindet dann aus „Aufträge“. Sie können ihn jederzeit wieder öffnen.', ok: 'Abschließen' })) act(() => api.post(`/projects/${projectId}/orders/done`, {}), 'Auftrag abgeschlossen'); }}><Icon name="check" size={16} /> {data.orders.length ? 'Auftrag von Hand abschließen' : 'Ohne Bestellung abschließen'}</button>}
      {mail && <OrderMail {...mail} onClose={() => setMail(null)} act={act} busy={busy} />}
    </div>
  );
}

function Order({ o, act, busy, canEk, suppliers, onMail }) {
  const ask = useAsk();
  const [open, setOpen] = useState(o.status === 'vorbereitet' && o.items.length <= 8);
  const prep = o.status === 'vorbereitet';
  const lager = !o.supplier_id;
  const issues = o.issues.filter((i) => !i.solved);
  const edit = prep && canEk;
  const patch = (b) => act(() => api.patch(`/orders/${o.id}`, b));
  const sum = o.items.reduce((s, i) => s + (i.price || 0) * i.qty, 0);
  const status = (status, msg) => act(() => api.post(`/orders/${o.id}/status`, { status }), msg);
  return (
    <section className={`card order ${issues.length ? 'trouble' : ''}`}>
      <div className="row between orderhead">
        <div className="grow"><h2>{o.supplier_name}</h2><span className="muted small">{o.number}{o.ordered_at ? ` · ${lager ? 'eingeplant' : 'bestellt'} am ${fmtDate(o.ordered_at)}` : ''}</span></div>
        <Badge color={ORDER_STATUS[o.status].color}>{orderLabel(o)}</Badge>
        <Menu className="ghost sm" title="Weitere Aktionen" items={[
          o.supplier_phone && { label: `Anrufen: ${o.supplier_phone}`, icon: 'phone', href: `tel:${o.supplier_phone}` },
          !prep && !lager && canEk && { label: 'Bestellung ansehen', icon: 'mail', onClick: () => onMail(o, 'ansehen') },
          ['bestellt', 'unterwegs', 'teilweise'].includes(o.status) && { label: 'Ohne Lieferschein bestätigen', hint: 'Alles ist da', icon: 'check', onClick: async () => { if (await ask({ title: 'Alles angekommen?', text: `${o.supplier_name}: Alle offenen Mengen gelten dann als geliefert.`, ok: 'Ja, alles da' })) status('geliefert', 'Als geliefert gespeichert'); } },
          edit && { label: 'Bestellung verwerfen', hint: 'Die Positionen bleiben im LV', icon: 'trash', danger: true, onClick: async () => { if (await ask({ title: 'Bestellung verwerfen?', ok: 'Verwerfen', danger: true })) act(() => api.del(`/orders/${o.id}`)); } },
        ]} />
      </div>
      {edit && lager && <Field label="Lieferant (leer = aus dem eigenen Lager)"><select value="" onChange={(e) => patch({ supplier_id: Number(e.target.value) || null })}><option value="">Eigenes Lager</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      {issues.map((i) => (
        <div key={i.id} className="issue">
          <div className="grow"><b><Icon name="alert" size={16} /> {issueLabel(i.issue)}: {fmtQty(i.issue_qty)} {i.unit}</b><div className="small">{i.text}{i.note ? `. ${i.note}` : ''}</div></div>
          {canEk && <div className="row">{!lager && <button className="btn sm" onClick={() => onMail(o, 'reklamation')}>Reklamieren</button>}<button className="btn sm" disabled={busy} onClick={() => act(() => api.post(`/delivery-items/${i.id}/solve`, { how: 'nachlieferung' }), SOLUTIONS.nachlieferung)}>Ersatz kommt</button><button className="btn sm" disabled={busy} onClick={async () => { if (await ask({ title: 'Kommt nicht mehr?', text: `${fmtQty(i.issue_qty)} ${i.unit || ''} werden gutgeschrieben und nicht mehr erwartet.`, ok: 'Gutschrift' })) act(() => api.post(`/delivery-items/${i.id}/solve`, { how: 'gutschrift' }), 'Gutschrift gespeichert'); }}>Gutschrift</button></div>}
        </div>
      ))}
      <button type="button" className="linkbtn itemtoggle" aria-expanded={open} onClick={() => setOpen(!open)}>{o.items.length} {o.items.length === 1 ? 'Position' : 'Positionen'}{canEk && sum > 0 ? ` · ${fmtEUR(sum)} netto` : ''} <Icon name="chevron" size={15} style={open ? { transform: 'rotate(180deg)' } : undefined} /></button>
      {open && <div className="orderitems">{o.items.map((i) => (
        <div key={i.id}><span className="grow">{i.text}{i.price ? <small className="muted"> {fmtEUR(i.price)} je {i.unit}</small> : null}</span>
          {edit ? <span className="row nowrap"><NumInput value={i.qty} onCommit={(v) => v > 0 && act(() => api.patch(`/orders/${o.id}/items/${i.id}`, { qty: v }))} title="Bestellmenge" /><span className="unit">{i.unit}</span><button className="btn sm ghost" aria-label={`${i.text} nicht bestellen`} onClick={() => act(() => api.del(`/orders/${o.id}/items/${i.id}`))}><Icon name="x" size={15} /></button></span>
            : <span className="nowrap">{i.delivered > 0 && i.open > 0 ? <><b>{fmtQty(i.open)}</b> von </> : null}{fmtQty(i.qty)} {i.unit}{i.delivered > 0 && i.open > 0 ? ' fehlen noch' : ''}{!i.open && !prep ? <Icon name="check" size={16} className="okcheck" /> : null}</span>}</div>
      ))}</div>}
      {o.status !== 'geliefert' && <div className="row orderfoot">
        {canEk ? <label className="row nowrap">Liefertermin <input type="date" value={o.delivery_date || ''} onChange={(e) => (!e.target.value || e.target.value > '2000') && patch({ delivery_date: e.target.value || null })} /></label> : <span>{o.delivery_date ? `Liefertermin ${fmtDate(o.delivery_date)}` : 'Liefertermin offen'}</span>}
        {!prep && lateText(o) && <Badge color="red">{lateText(o)}</Badge>}
        <span className="grow" />
        {edit && (lager ? <button className="btn primary" disabled={busy} onClick={() => status('bestellt', 'Eingeplant')}>Aus dem Lager einplanen</button> : <button className="btn primary" onClick={() => onMail(o, 'bestellung')}><Icon name="mail" size={16} /> Bestellen</button>)}
        {o.status === 'bestellt' && <button className="btn" disabled={busy} onClick={() => status('unterwegs', 'Der Kunde sieht: unterwegs')}>Ist unterwegs</button>}
        {!prep && <Link className="btn primary" to={`/lieferung/${o.id}`}><Icon name="edit" size={16} /> Lieferung annehmen</Link>}
      </div>}
      {o.deliveries.length > 0 && <div className="slips">{o.deliveries.map((d) => <div key={d.id}>{d.document_id ? <a href={docUrl(d.document_id)} target="_blank" rel="noreferrer"><Icon name="file" size={15} /> Lieferschein {d.number}</a> : <span>Lieferung bestätigt</span>} <span className="muted small">{fmtDateTime(d.created_at)}{d.receiver ? ` · angenommen von ${d.receiver}` : ''}{d.user_name ? ` · ${d.user_name}` : ''}</span>{d.photos.length > 0 && <span className="slip-pics">{d.photos.map((id) => <a key={id} href={docUrl(id)} target="_blank" rel="noreferrer"><img src={docUrl(id)} alt="Foto der Lieferung" loading="lazy" /></a>)}</span>}</div>)}</div>}
    </section>
  );
}

/** Bestellung oder Reklamation: Text prüfen, im eigenen Mailprogramm senden, danach bestätigen. */
function OrderMail({ order, kind, onClose, act, busy }) {
  const complaint = kind === 'reklamation';
  const { data } = useLoad(`/orders/${order.id}/mail${complaint ? '?kind=reklamation' : ''}`);
  const [edit, setEdit] = useState({});
  const [opened, setOpened] = useState(false);
  const [run] = useAction();
  const toast = useToast();
  if (!data) return null;
  const m = { ...data, ...edit };
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });
  const send = kind === 'bestellung';
  const confirm = async (channel) => { if (await act(() => api.post(`/orders/${order.id}/status`, { status: 'bestellt', channel, ...m }), 'Als bestellt gespeichert')) onClose(); };
  return (
    <Modal wide title={complaint ? `Reklamation an ${order.supplier_name}` : `Bestellung bei ${order.supplier_name}`} onClose={onClose} footer={!send ? (complaint ? <><button className="btn" onClick={onClose}>Schließen</button><a className="btn primary" href={mailto(m.to, m.subject, m.body)}><Icon name="send" /> Im Mailprogramm öffnen</a></> : <button className="btn" onClick={onClose}>Schließen</button>)
      : opened ? <><b className="grow">Ist die Bestellung raus?</b><button className="btn" onClick={() => setOpened(false)}>Noch nicht</button><button className="btn success" disabled={busy} onClick={() => confirm('mail')}><Icon name="check" /> Ja, bestellt</button></>
        : <><button className="btn ghost" disabled={busy} onClick={() => confirm('telefon')}>Telefonisch bestellt</button><button className="btn ghost" onClick={() => setOpened(true)}>Schon gesendet</button><a className="btn primary" href={mailto(m.to, m.subject, m.body)} onClick={() => setTimeout(() => setOpened(true), 400)}><Icon name="send" /> Im Mailprogramm öffnen</a></>}>
      <div className="stack">
        {send && !order.delivery_date && <div className="callout warn">Es ist noch kein Liefertermin eingetragen. In der Mail steht: „bitte nennen“.</div>}
        <Field label="An"><input value={m.to} readOnly={!send && !complaint} onChange={set('to')} placeholder="Keine E-Mail beim Lieferanten hinterlegt" /></Field>
        <Field label="Betreff"><input value={m.subject} readOnly={!send && !complaint} onChange={set('subject')} /></Field>
        <Field label="Text"><textarea rows={14} value={m.body} readOnly={!send && !complaint} onChange={set('body')} /></Field>
        <div className="row"><button className="btn sm" onClick={async () => { if (await copyText(`Betreff: ${m.subject}\n\n${m.body}`)) toast('Text kopiert', 'ok'); }}><Icon name="copy" size={15} /> Kopieren</button>
          {!Object.keys(edit).length && <button className="btn sm" onClick={async () => { if (await run(() => download(`/orders/${order.id}/eml${complaint ? '?kind=reklamation' : ''}`, 'Bestellung.eml'), 'Entwurf gespeichert – in Outlook öffnen und senden')) setOpened(send); }}><Icon name="download" size={15} /> Outlook-Entwurf</button>}</div>
      </div>
    </Modal>
  );
}
