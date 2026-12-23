// Angebot: mit einem Klick erstellen, ansehen, an den Kunden senden, Ergebnis eintragen
import { useEffect, useRef, useState } from 'react';
import { api, docUrl, download } from '../api.js';
import { Badge, Empty, Field, Modal, TextInput, copyText, useAction, useAsk, useIsMobile, useLoad, useToast } from './ui.jsx';
import Icon from './Icon.jsx';
import { FINAL_STATUS, FOLLOWUP_RESULTS } from '../../../shared/status.js';
import { fmtDate, fmtEUR, fmtPct } from '../../../shared/format.js';

const keyOf = (x) => (x.type === 'document' ? `doc${x.document_id}` : x.type);

export default function OfferBuilder({ project, reload, goPrices, stale, setStatus }) {
  const [mailFor, setMailFor] = useState(null);
  const latest = project.offers[0];
  const sent = project.offers.find((o) => o.status === 'versendet');
  const final = FINAL_STATUS.includes(project.status);
  const [again, setAgain] = useState(false);
  if (!project.lvs.length) return <div className="card"><Empty>Zuerst ein LV hochladen, dann entsteht hier das Angebot.<br /><button className="btn primary" style={{ marginTop: 12 }} onClick={goPrices}>LV hochladen</button></Empty></div>;
  const showCreate = !final && (!latest || stale || again);
  return (
    <div className="stack">
      {final && <div className={`callout big ${project.status === 'auftrag' ? 'good' : ''}`}><Icon name={project.status === 'auftrag' ? 'check' : 'x'} size={22} /><b>{project.status === 'auftrag' ? 'Auftrag erhalten' : 'Leider verloren'}</b></div>}
      {latest && (
        <div className="card offercard">
          <div className="grow">
            <div className="muted small">Angebot {latest.number}</div>
            <div className="offersum">{fmtEUR(latest.total_net)} <span className="muted">netto</span></div>
            <div className="row">{latest.status === 'versendet' ? <Badge color="green">gesendet am {fmtDate(latest.sent_at)}</Badge> : <Badge color="blue">noch nicht gesendet</Badge>}{stale && <Badge color="yellow">Preise danach geändert</Badge>}</div>
          </div>
          <div className="row">
            {latest.document_id && <a className="btn" href={docUrl(latest.document_id)} target="_blank" rel="noreferrer"><Icon name="file" /> Ansehen</a>}
            {!final && latest.document_id && <button className={`btn ${latest.status !== 'versendet' && !stale ? 'primary' : ''}`} onClick={() => setMailFor(latest.id)}><Icon name="send" /> {latest.status === 'versendet' ? 'Mail ansehen' : 'An Kunden senden'}</button>}
          </div>
        </div>
      )}
      {sent && !final && <Result project={project} reload={reload} setStatus={setStatus} />}
      {showCreate ? <Create project={project} stale={stale} reload={reload} goPrices={goPrices} onCreated={(id) => { setAgain(false); setMailFor(id); }} />
        : !final && <div className="row"><button className="btn ghost" onClick={() => setAgain(true)}><Icon name="refresh" size={16} /> Angebot neu erstellen</button></div>}
      {project.offers.length > 1 && (
        <details className="card"><summary>Frühere Versionen ({project.offers.length - 1})</summary>
          <div className="list" style={{ marginTop: 8 }}>{project.offers.slice(1).map((o) => <div key={o.id} className="row between"><span><b>{o.number}</b> · {fmtEUR(o.total_net)} <span className="muted small">{o.status === 'versendet' ? `gesendet ${fmtDate(o.sent_at)}` : `erstellt ${fmtDate(o.created_at)}`}</span></span><a className="btn sm" href={docUrl(o.document_id)} target="_blank" rel="noreferrer">Ansehen</a></div>)}</div>
        </details>
      )}
      {mailFor && <OfferMail offerId={mailFor} portal={project.source === 'portal'} onClose={() => { setMailFor(null); reload(); }} />}
    </div>
  );
}

/** Ein Klick mit sinnvollen Vorgaben; wer mehr will, klappt „Anpassen“ auf. */
function Create({ project, stale, reload, goPrices, onCreated }) {
  const [lvId, setLvId] = useState(project.lvs.at(-1).id);
  const prev = useLoad(`/projects/${project.id}/offer-preview?lv_id=${lvId}`, [lvId, project.updated_at]);
  const [parts, setParts] = useState([]);
  const [extras, setExtras] = useState([]);
  const [longText, setLongText] = useState(true);
  const [validDays, setValidDays] = useState('');
  const [run, busy] = useAction();
  const ask = useAsk();
  const d = prev.data;
  const inited = useRef(null);
  useEffect(() => {
    if (!d || inited.current === d.lv.id) return; // eigene Anpassungen nicht überschreiben
    inited.current = d.lv.id;
    setParts([{ ...d.covers[0] }, { ...d.lvVariants[0] }]);
    setExtras(d.extras.map((e) => e.type));
  }, [d]);
  if (!d) return <div className="card muted">Lade …</div>;
  const has = (x) => parts.some((p) => keyOf(p) === keyOf(x));
  const toggle = (x) => setParts(has(x) ? parts.filter((p) => keyOf(p) !== keyOf(x)) : [...parts, x]);
  const move = (i, to) => { const n = [...parts]; const [it] = n.splice(i, 1); n.splice(to, 0, it); setParts(n); };
  const swap = (list, x) => { // genau eine Variante (Deckblatt) aktiv
    const i = parts.findIndex((p) => list.some((c) => keyOf(c) === keyOf(p)));
    const rest = parts.filter((p) => !list.some((c) => keyOf(c) === keyOf(p)));
    if (x) rest.splice(i < 0 ? 0 : i, 0, x);
    setParts(rest);
  };
  const problems = d.checks.filter((c) => c.severity !== 'ok');
  const errors = problems.filter((c) => c.severity === 'error');
  const create = async () => {
    if (errors.length && !(await ask({ title: 'Trotzdem erstellen?', text: `${errors.map((e) => e.msg).join('\n')}\n\nDiese Positionen stehen dann ohne Preis im Angebot.`, ok: 'Trotzdem erstellen' }))) return;
    const r = await run(() => api.post(`/projects/${project.id}/offers`, { lv_id: lvId, parts, extras, long_text: longText, valid_days: validDays || undefined }), (x) => `Angebot ${x.number} ist fertig`);
    if (r) { await reload(); onCreated(r.id); }
  };
  const cover = parts.find((p) => d.covers.some((c) => keyOf(c) === keyOf(p)));
  const attachments = d.attachments.map((a) => ({ type: 'document', document_id: a.id, label: a.filename, cat: a.category })).filter((x) => !d.covers.some((c) => keyOf(c) === keyOf(x)));
  return (
    <div className="card createoffer">
      <div className="row between">
        <div>
          <h2 style={{ marginBottom: 4 }}>{stale ? 'Angebot mit den neuen Preisen erstellen' : 'Angebot erstellen'}</h2>
          <div className="muted">Für {project.customer_name || 'den Kunden'} · {parts.map((p) => p.label.replace(/ \(.*\)/, '')).join(' + ') || 'nichts ausgewählt'}</div>
        </div>
        <div className="right"><div className="offersum">{fmtEUR(d.totals.net)}</div><div className="muted small">netto · brutto {fmtEUR(d.totals.gross)} · Marge {fmtPct(d.totals.margin_pct)}</div></div>
      </div>
      {problems.map((c) => <div key={c.msg} className={`flag ${c.severity}`}><Icon name="alert" size={16} /><span className="grow">{c.msg}</span><button className="btn sm" onClick={goPrices}>Zu den Preisen</button></div>)}
      <button className={`btn big-cta ${errors.length ? '' : 'primary'}`} disabled={busy || !parts.length} onClick={create}><Icon name="file" /> {busy ? 'PDF wird erstellt …' : errors.length ? 'Trotzdem erstellen' : 'Angebot erstellen'}</button>
      <details>
        <summary>Anpassen: Deckblatt, Anhänge, Reihenfolge</summary>
        <div className="grid g2" style={{ marginTop: 14 }}>
          <div className="stack">
            {project.lvs.length > 1 && <Field label="LV"><select value={lvId} onChange={(e) => setLvId(Number(e.target.value))}>{project.lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
            <Field label="Deckblatt"><select value={cover ? keyOf(cover) : ''} onChange={(e) => swap(d.covers, d.covers.find((c) => keyOf(c) === e.target.value))}>{d.covers.map((c) => <option key={keyOf(c)} value={keyOf(c)}>{c.label}</option>)}<option value="">ohne Deckblatt</option></select></Field>
            <div className="optlist"><span>Leistungsverzeichnis</span>{d.lvVariants.map((c) => <label key={keyOf(c)}><input type="checkbox" checked={has(c)} onChange={() => toggle(c)} /> {c.label}</label>)}
              {parts.some((p) => p.type === 'lv_generated') && <label className="sub"><input type="checkbox" checked={longText} onChange={(e) => setLongText(e.target.checked)} /> mit Langtexten</label>}</div>
            {attachments.length > 0 && <div className="optlist"><span>Anhänge aus den Unterlagen</span>{attachments.map((x) => <label key={x.document_id}><input type="checkbox" checked={has(x)} onChange={() => toggle(x)} /> {x.label}{x.cat === 'lieferantenangebot' && <Badge color="yellow">Lieferantenangebot – intern</Badge>}</label>)}</div>}
            {d.extras.length > 0 && <div className="optlist"><span>Zusätzlich an die Mail anhängen</span>{d.extras.map((x) => <label key={x.type}><input type="checkbox" checked={extras.includes(x.type)} onChange={(e) => setExtras(e.target.checked ? [...extras, x.type] : extras.filter((t) => t !== x.type))} /> {x.label}</label>)}</div>}
            <Field label="Gültig (Tage)"><input style={{ width: 120 }} inputMode="numeric" value={validDays} onChange={(e) => setValidDays(e.target.value.replace(/\D/g, ''))} placeholder="Standard" /></Field>
          </div>
          <div><div className="muted small" style={{ marginBottom: 6 }}>Reihenfolge im PDF</div>
            {parts.map((p, i) => (
              <div key={keyOf(p)} className="dragitem"><b>{i + 1}.</b><span className="grow">{p.label}</span>
                <button className="btn sm ghost" aria-label="Nach oben" disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button><button className="btn sm ghost" aria-label="Nach unten" disabled={i === parts.length - 1} onClick={() => move(i, i + 1)}>↓</button>
              </div>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}

/** Nach dem Versand: Was hat der Kunde gesagt? */
function Result({ project, reload, setStatus }) {
  const [run, busy] = useAction();
  const [note, setNote] = useState('');
  const [later, setLater] = useState(false);
  const [date, setDate] = useState(() => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const f = project.followups.filter((x) => x.status === 'offen').sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const phone = project.contact_phone || project.customer_phone;
  const today = new Date().toISOString().slice(0, 10);
  const done = async (result) => {
    if (f && result !== 'verloren') { await run(() => api.patch(`/followups/${f.id}`, { result, note: note || undefined, due_date: result === 'erneut' ? date : undefined }), FOLLOWUP_RESULTS.find((r) => r.id === result).label); reload(); if (result === 'auftrag') await setStatus('auftrag'); }
    else if (result === 'erneut') { await run(() => api.post(`/projects/${project.id}/followups`, { due_date: date, note: note || 'Nachfassen' }), 'Erinnerung gesetzt'); reload(); }
    else { if (note) await run(() => api.post(`/projects/${project.id}/notes`, { text: note, kind: 'telefon' })); await setStatus(result); }
    setLater(false); setNote('');
  };
  return (
    <div className="card stack">
      <div className="row between"><h2 style={{ margin: 0 }}>Was sagt der Kunde?</h2>{f && <Badge color={f.due_date < today ? 'red' : f.due_date === today ? 'yellow' : 'gray'}>nachfassen {f.due_date < today ? 'seit' : f.due_date === today ? 'heute' : 'am'} {f.due_date === today ? '' : fmtDate(f.due_date)}</Badge>}</div>
      {phone && <div><a className="btn" href={`tel:${phone}`}><Icon name="phone" size={16} /> {project.contact_name ? `${project.contact_name}: ` : ''}{phone}</a></div>}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notiz zum Gespräch (optional)" aria-label="Notiz zum Gespräch" />
      {later ? (
        <div className="row"><span>Wieder erinnern am</span><input type="date" style={{ width: 170 }} min={today} value={date} onChange={(e) => setDate(e.target.value)} /><button className="btn primary" disabled={busy || !date} onClick={() => done('erneut')}>Erinnern</button><button className="btn ghost" onClick={() => setLater(false)}>Abbrechen</button></div>
      ) : (
        <div className="row">
          <button className="btn success" disabled={busy} onClick={() => done('auftrag')}><Icon name="check" /> Auftrag erhalten</button>
          <button className="btn" disabled={busy} onClick={() => setLater(true)}><Icon name="clock" /> Noch offen – später erinnern</button>
          <button className="btn danger" disabled={busy} onClick={() => done('verloren')}><Icon name="x" /> Verloren</button>
        </div>
      )}
    </div>
  );
}

/** Angebot senden: Handy → Teilen-Menü mit PDF, PC → fertiger Mail-Entwurf. Versendet wird immer vom Benutzer selbst. */
function OfferMail({ offerId, portal, onClose }) {
  const { data: o, reload } = useLoad(`/offers/${offerId}`, [offerId]);
  const [to, setTo] = useState('');
  const [days, setDays] = useState(7);
  const [opened, setOpened] = useState(false);
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const isMobile = useIsMobile();
  useEffect(() => { if (o) setTo((t) => t || o.to); }, [o]);
  useEffect(() => {
    // PDF vorab laden: Das Teilen-Menü darf nur direkt nach dem Antippen geöffnet werden
    if (!o || !navigator.canShare) return;
    fetch(docUrl(o.document_id, false)).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (!b) return; const f = new File([b], `Angebot_${o.number}.pdf`, { type: 'application/pdf' }); if (navigator.canShare({ files: [f] })) setFile(f); }).catch(() => {});
  }, [o?.document_id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return null;
  const isSent = o.status === 'versendet';
  const patch = async (b) => { await run(() => api.patch(`/offers/${offerId}`, b)); reload(); };
  const share = async () => { try { await navigator.share({ files: [file], title: o.mail_subject, text: o.mail_body }); setOpened(true); } catch (e) { if (e.name !== 'AbortError') toast(`Teilen nicht möglich: ${e.message}`, 'err'); } };
  const eml = async () => { if (await run(() => download(`/offers/${offerId}/eml?to=${encodeURIComponent(to)}`, 'Angebot.eml'), 'Mail-Entwurf heruntergeladen – bitte öffnen und senden')) setOpened(true); };
  const useShare = isMobile && file;
  const confirmSent = async () => { const r = await run(() => api.post(`/offers/${offerId}/sent`, { followup_days: Number(days) || 7, to, subject: o.mail_subject, body: o.mail_body }), 'Als gesendet gespeichert – Emca erinnert ans Nachfassen'); if (r) onClose(); };
  // Anfrage kam über das Kundenportal: Ein Klick genügt, eine Mail ist nicht nötig
  const release = async () => { const r = await run(() => api.post(`/offers/${offerId}/sent`, { followup_days: Number(days) || 7, portal: true }), 'Der Kunde sieht Ihr Angebot jetzt in Emca'); if (r) onClose(); };
  return (
    <Modal title={`Angebot ${o.number} senden`} onClose={onClose} footer={isSent ? <button className="btn" onClick={onClose}>Schließen</button> : opened ? (
      <><span className="grow"><b>Haben Sie die Mail abgeschickt?</b></span><button className="btn" onClick={() => setOpened(false)}>Noch nicht</button><button className="btn success" disabled={busy} onClick={confirmSent}><Icon name="check" /> Ja, gesendet</button></>
    ) : (
      <><button className="btn ghost" onClick={() => setOpened(true)}>Schon gesendet</button><span className="grow" /><button className="btn primary" disabled={busy} onClick={useShare ? share : eml}><Icon name="send" /> {useShare ? 'Mail mit PDF öffnen' : 'Mail-Entwurf mit PDF öffnen'}</button></>
    )}>
      <div className="stack">
        {portal && !isSent && <div className="callout good row between"><span className="grow"><b>Der Kunde wartet in Emca auf Ihre Preise.</b> Mit der Freigabe sieht er Preise, Hinweise und PDF. Einkaufspreise und Aufschläge sieht er nicht.</span><button className="btn success" disabled={busy} onClick={release}><Icon name="check" /> Für den Kunden freigeben</button></div>}
        {isSent && <div className="callout good">Gesendet am {fmtDate(o.sent_at)}.</div>}
        <a className="filechip" href={docUrl(o.document_id)} target="_blank" rel="noreferrer"><Icon name="file" /><b className="grow">Angebot_{o.number}.pdf</b><span>Ansehen</span></a>
        <Field label="An"><input type="email" value={to} readOnly={isSent} onChange={(e) => setTo(e.target.value)} placeholder="E-Mail des Kunden" /></Field>
        <Field label="Betreff"><TextInput value={o.mail_subject} readOnly={isSent} onCommit={(v) => patch({ mail_subject: v })} /></Field>
        <Field label="Text"><TextInput multiline rows={11} value={o.mail_body} readOnly={isSent} onCommit={(v) => patch({ mail_body: v })} /></Field>
        <div className="row small">
          {useShare && to && <button className="btn sm" onClick={async () => { if (await copyText(to)) toast('Adresse kopiert', 'ok'); }}><Icon name="copy" size={15} /> Adresse kopieren</button>}
          <button className="btn sm" onClick={async () => { if (await copyText(o.mail_body)) toast('Text kopiert', 'ok'); }}><Icon name="copy" size={15} /> Text kopieren</button>
          <a className="btn sm" href={docUrl(o.document_id, false)}><Icon name="download" size={15} /> PDF speichern</a>
          {!isSent && <label className="row small" style={{ marginLeft: 'auto' }}>ans Nachfassen erinnern in <input style={{ width: 56 }} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} /> Tagen</label>}
        </div>
      </div>
    </Modal>
  );
}
