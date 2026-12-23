// Händler ohne Konto: Preise über den Link eintragen. Zwischenstände werden automatisch gespeichert.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, download } from '../api.js';
import { Field, Modal, copyText, useAction, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Chat from './Chat.jsx';
import { fmtDate, fmtEUR, fmtNum, fmtQty, parseNum } from '../../../shared/format.js';
import { TEST } from '../testversion.js';

const show = (v) => (v === null || v === undefined ? '' : (Math.round(v * 100) === v * 100 ? v.toFixed(2) : String(v)).replace('.', ','));

export default function DealerBid() {
  const { token } = useParams();
  const url = `/public/bid/${token}`;
  const nav = useNavigate();
  const { state } = useLocation();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [items, setItems] = useState({});
  const [bid, setBid] = useState({ freight: '', delivery_time: '', valid_until: '', note: '' });
  const [edit, setEdit] = useState(true);
  const [decline, setDecline] = useState(null);
  const [saved, setSaved] = useState('');
  const [notes, setNotes] = useState(new Set());
  const [run, busy] = useAction();
  const toast = useToast();
  const refs = useRef([]);
  const dirty = useRef(false);
  const take = useCallback((x, reset) => {
    setD(x);
    if (reset) {
      setItems(Object.fromEntries(Object.entries(x.items).map(([id, i]) => [id, { price: show(i.price), note: i.note || '' }])));
      setBid({ freight: show(x.bid.freight), delivery_time: x.bid.delivery_time || '', valid_until: x.bid.valid_until || '', note: x.status === 'abgesagt' ? '' : x.bid.note || '' });
      setEdit(x.open && !['abgegeben', 'abgesagt'].includes(x.status)); dirty.current = false;
    }
  }, []);
  useEffect(() => { api.get(url).then((x) => take(x, true)).catch((e) => setError(e.message)); }, [url, take]);
  const rows = useMemo(() => (d?.positions || []).filter((p) => p.pos_type !== 'T'), [d]);
  const parsed = (id) => { const v = items[id]?.price; return v ? parseNum(v) : null; };
  const badPos = rows.filter((p) => { const v = items[p.id]?.price?.trim(); if (!v) return false; const n = parseNum(v); return n === null || n < 0; });
  const badFreight = bid.freight.trim() !== '' && !(parseNum(bid.freight) >= 0);
  const payload = (submit) => ({ submit, items: Object.fromEntries(rows.filter((p) => items[p.id]).map((p) => [p.id, { price: parsed(p.id), note: items[p.id].note }])), bid: { ...bid, freight: parseNum(bid.freight) } });
  // Zwischenstand sichern, solange noch nichts abgegeben ist
  useEffect(() => {
    if (!d || !edit || d.status === 'abgegeben' || !dirty.current || badPos.length || badFreight) return undefined;
    const t = setTimeout(async () => { setSaved('speichert …'); try { await api.put(url, payload(false)); setSaved('Zwischenstand gespeichert'); } catch (e) { setSaved(`Nicht gespeichert: ${e.message}`); } }, 900);
    return () => clearTimeout(t);
  }, [items, bid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <div className="splash"><div className="ask-box"><h2>Anfrage nicht gefunden</h2><p className="muted">{error}</p></div></div>;
  if (!d) return <div className="splash"><img className="brand-mark" src="/icon.svg" alt="" /></div>;
  const set = (id, k, v) => { dirty.current = true; setItems((x) => ({ ...x, [id]: { ...x[id], [k]: v } })); };
  const setB = (k) => (e) => { dirty.current = true; setBid({ ...bid, [k]: e.target.value }); };
  const key = (e, i) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const n = refs.current[i + 1]; if (n) n.focus(); else e.currentTarget.blur(); } if (e.key === 'ArrowUp') { e.preventDefault(); refs.current[i - 1]?.focus(); } };
  const paste = (e, i) => {
    const lines = e.clipboardData.getData('text').replace(/\r?\n$/, '').split(/\r?\n/).map((l) => l.split('\t')[0].trim());
    if (lines.length < 2) return;
    e.preventDefault(); dirty.current = true;
    setItems((x) => { const n = { ...x }; lines.forEach((l, k) => { const p = rows[i + k]; if (p && l) n[p.id] = { ...n[p.id], price: l }; }); return n; });
    toast(`${Math.min(lines.length, rows.length - i)} Preise eingefügt`, 'ok');
  };
  const priced = rows.filter((p) => parsed(p.id) !== null).length;
  const sum = rows.reduce((a, p) => a + (p.pos_type === 'N' && p.qty !== null && parsed(p.id) !== null ? Math.round(parsed(p.id) * p.qty * 100) / 100 : 0), 0) + (parseNum(bid.freight) || 0);
  const again = d.status === 'abgegeben';
  const submit = async () => {
    if (badPos.length) return toast(`Pos. ${badPos[0].oz || badPos[0].short_text}: „${items[badPos[0].id].price}“ ist kein gültiger Preis`, 'err');
    if (badFreight) return toast('Fracht: bitte eine Zahl eintragen', 'err');
    const r = await run(() => api.put(url, payload(true)), 'Angebot abgegeben');
    if (r) { take(r, true); window.scrollTo(0, 0); }
    return null;
  };
  const u = d.customer || { name: 'Auftraggeber' }, q = d.request; // in der Auftragsbörse bis zur Zusage unbekannt
  let last = null;
  return (
    <div className="portal dealer">
      <header className="ptop"><span className="brand"><img className="brand-mark" src="/icon.svg" alt="" />Emca</span><span className="grow" />{TEST ? <button className="btn sm" onClick={() => (state?.neu ? nav('/boerse') : nav(-1))}>Zurück</button> : <span className="muted small">Preisanfrage für {d.dealer}</span>}</header>
      <main className="pmain">
        <div className="phead"><div className="grow"><div className="muted">{d.is_public ? 'Auftragsbörse' : <>Preisanfrage von <b>{u.company || u.name}</b></>}</div><h1>{q.name}</h1></div>{q.has_file && <button className="btn" onClick={() => run(() => download(`${url}/file`, q.file_name))}><Icon name="download" size={16} /> Original-LV</button>}</div>
        <div className="card pinfo">
          <dl>
            {q.deadline && <><dt>Preise bis</dt><dd>{fmtDate(q.deadline)}</dd></>}{q.desired_date && <><dt>Lieferung ab</dt><dd>{fmtDate(q.desired_date)}</dd></>}{q.site && <><dt>Baustelle</dt><dd>{q.site}</dd></>}
            <dt>Ansprechpartner</dt><dd>{d.customer ? <>{u.name}{u.phone && <> · <a href={`tel:${u.phone}`}>{u.phone}</a></>} · <a href={`mailto:${u.email}`}>{u.email}</a></> : 'erfahren Sie mit der Zusage, Rückfragen gehen über Emca'}</dd>
          </dl>
          {q.note && <p className="notetext">{q.note}</p>}
        </div>
        {d.is_public && d.open && !TEST && <div className="callout amber row between"><span><b>Diesen Link aufheben.</b> Nur darüber kommen Sie wieder zu Ihrem Angebot, zu Rückfragen und zur Zusage.</span><span className="row"><button className="btn sm" onClick={async () => { if (await copyText(location.href)) toast('Link kopiert', 'ok'); }}>Kopieren</button><a className="btn sm" href={`mailto:?subject=${encodeURIComponent(`Mein Angebot: ${q.name}`)}&body=${encodeURIComponent(location.href)}`}>An mich mailen</a></span></div>}
        {d.result === 'zusage' && <div className="callout good big"><Icon name="check" /> <span><b>Sie haben den Zuschlag.</b> Bitte stimmen Sie Lieferung und Rechnung direkt mit {u.name} ab.</span></div>}
        {d.result === 'absage' && <div className="callout big">Der Kunde hat sich für ein anderes Angebot entschieden. Danke für Ihre Preise.</div>}
        {d.result === 'beendet' && <div className="callout big">Die Anfrage wurde ohne Auftrag beendet.</div>}
        {d.open && again && !edit && <div className="callout good row between"><span><b>Ihr Angebot ist abgegeben</b> ({fmtDate(d.bid.submitted_at)}, {fmtEUR(sum)} netto).</span><button className="btn" onClick={() => setEdit(true)}>Preise ändern</button></div>}
        {d.open && d.status === 'abgesagt' && !edit && <div className="callout row between"><span>Sie haben abgesagt.</span><button className="btn" onClick={() => setEdit(true)}>Doch anbieten</button></div>}

        {(edit || priced > 0) && (
          <div className="card plist dprices">
            {d.positions.map((p) => {
              const t = p.title_path && p.title_path !== last ? <div key={`t${p.id}`} className="ptitle">{p.title_path}</div> : null; last = p.title_path;
              if (p.pos_type === 'T') return [t, <div key={p.id} className="ppos note muted small">{p.short_text}</div>];
              const i = rows.indexOf(p); const it = items[p.id] || {}; const n = parsed(p.id);
              const bad = badPos.includes(p); const noteOpen = it.note || notes.has(p.id);
              return [t, (
                <div key={p.id} className={`dpos ${n !== null && !bad ? 'ok' : ''}`}>
                  <span className="ppos-oz muted small">{p.oz}</span>
                  <div className="ppos-text"><b>{p.short_text}</b>{p.pos_type !== 'N' && <span className="muted small"> {p.pos_type === 'B' ? 'Bedarfsposition' : 'Alternativposition'}</span>}{p.long_text && <details><summary className="small">Beschreibung</summary><div className="small notetext">{p.long_text}</div></details>}
                    {edit ? noteOpen ? <input className="dnote" autoFocus={notes.has(p.id) && !it.note} value={it.note || ''} onChange={(e) => set(p.id, 'note', e.target.value)} placeholder="Fabrikat, Alternative oder Hinweis" aria-label={`Hinweis Pos. ${p.oz || i + 1}`} /> : <button type="button" className="linkbtn small" tabIndex={-1} onClick={() => setNotes(new Set(notes).add(p.id))}>Hinweis oder Alternative</button> : it.note && <div className="muted small">{it.note}</div>}</div>
                  <span className="dqty mono">{p.qty === null ? 'Menge offen' : `${fmtQty(p.qty)} ${p.unit || ''}`}</span>
                  {edit ? <label className="dprice"><input ref={(el) => { refs.current[i] = el; }} inputMode="decimal" enterKeyHint="next" autoComplete="off" className={bad ? 'missing' : ''} value={it.price || ''} placeholder="Preis" aria-label={`Einzelpreis Pos. ${p.oz || i + 1}`} onChange={(e) => set(p.id, 'price', e.target.value)} onKeyDown={(e) => key(e, i)} onPaste={(e) => paste(e, i)} onFocus={(e) => e.target.select()} /><small>€ / {p.unit || 'Einh.'}</small></label> : <b className="dprice mono">{n === null ? <span className="gap">kein Preis</span> : `${fmtNum(n)} €`}</b>}
                  <b className="dsum mono">{n !== null && p.qty !== null && !bad ? fmtEUR(n * p.qty) : ''}</b>
                </div>
              )];
            })}
          </div>
        )}
        {edit && (
          <div className="card stack">
            <h2>Konditionen</h2>
            <div className="grid g3"><Field label="Fracht gesamt € (0 = frei)"><input inputMode="decimal" value={bid.freight} onChange={setB('freight')} placeholder="keine Angabe" /></Field><Field label="Lieferzeit"><input value={bid.delivery_time} onChange={setB('delivery_time')} placeholder="z. B. 5 Werktage" /></Field><Field label="Gültig bis"><input type="date" value={bid.valid_until} onChange={setB('valid_until')} /></Field></div>
            <Field label="Bemerkung (optional)"><textarea rows={2} value={bid.note} onChange={setB('note')} placeholder="z. B. Mindestmenge, Zahlungsbedingungen" /></Field>
          </div>
        )}
        <details className="card" open={d.unread > 0 || undefined} onToggle={(e) => { if (e.currentTarget.open && d.unread) api.post(`${url}/seen`).catch(() => {}); }}>
          <summary><b>Rückfragen an {u.name}</b>{d.messages.length > 0 && ` (${d.messages.length})`}</summary>
          <Chat messages={d.messages} me="haendler" other={u.name} onSend={async (text) => { const r = await run(() => api.post(`${url}/messages`, { text })); if (r) take(r, false); return r; }} />
        </details>
        <p className="muted small">Alle Preise netto. Andere Händler sehen Ihre Preise nicht. {d.open && !again && edit && 'Der Kunde sieht sie erst, wenn Sie das Angebot abgeben.'}</p>
      </main>
      {edit && d.open && (
        <div className="dbar">
          <div className="grow"><b className="offersum">{fmtEUR(sum)}</b><span className="muted small"> netto · {priced} von {rows.length} Preisen</span><div className="muted small">{again ? 'Änderungen gelten erst nach dem Abgeben' : saved || 'Enter springt zum nächsten Preis'}</div></div>
          {again ? <button className="btn" onClick={() => take(d, true)}>Verwerfen</button> : <button className="btn ghost" onClick={() => setDecline('')}>Absagen</button>}
          <button className="btn primary" disabled={busy || !priced} onClick={submit}>{again ? 'Änderungen abgeben' : 'Angebot abgeben'}</button>
        </div>
      )}
      {decline !== null && (
        <Modal title="Anfrage absagen" onClose={() => setDecline(null)} footer={<><button className="btn" onClick={() => setDecline(null)}>Zurück</button><button className="btn primary" disabled={busy} onClick={async () => { const r = await run(() => api.post(`${url}/decline`, { note: decline }), 'Absage geschickt'); if (r) { setDecline(null); take(r, true); } }}>Absagen</button></>}>
          <Field label="Grund (optional)"><textarea rows={3} autoFocus value={decline} onChange={(e) => setDecline(e.target.value)} placeholder="z. B. Sortiment führen wir nicht" /></Field>
        </Modal>
      )}
    </div>
  );
}
