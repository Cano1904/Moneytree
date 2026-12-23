// Übergaben: Außendienst sieht den Stand seiner Meldungen, Innendienst arbeitet sie ab
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, docUrl } from '../api.js';
import { Badge, Empty, Field, Menu, Modal, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { VoicePlayer } from '../components/Voice.jsx';
import Chat from '../portal/Chat.jsx';
import { useApp } from '../App.jsx';
import { NOTE_STATUS } from '../../../shared/fieldNote.js';
import { fmtDate, fmtDateTime } from '../../../shared/format.js';

const READABLE = /\.(pdf|xlsx|xlsm|csv|docx|x8\d|d8\d|p8\d|xml|txt|png|jpe?g)$/i;
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const utc = (s) => (/[zZ]$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
const dueText = (iso) => (iso < today() ? `überfällig seit ${fmtDate(iso)}` : iso === today() ? 'heute' : `bis ${fmtDate(iso)}`);

function MakeLv({ n, onClose, onDone }) {
  const readable = n.files.filter((d) => READABLE.test(d.filename) && !d.mime?.startsWith('image/'));
  const photos = n.files.filter((d) => d.mime?.startsWith('image/'));
  const [f, setF] = useState({ name: '', customer_name: '', document_id: readable[0]?.id || '' });
  const [run, busy] = useAction();
  const nav = useNavigate();
  const save = async (e) => {
    e.preventDefault();
    const r = await run(() => api.post(`/field-notes/${n.id}/project`, f), (x) => (x.count ? `${x.count} Positionen erkannt – bitte kurz prüfen` : 'LV angelegt'));
    if (r) { onDone(); nav(`/projekte/${r.project_id}?tab=lv`, { state: { warnings: r.warnings } }); }
  };
  return (
    <Modal title="LV daraus machen" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" form="makelv" disabled={busy || !f.name.trim() || (!n.customer && !f.customer_name.trim())}>{busy ? 'Wird angelegt …' : 'LV anlegen'}</button></>}>
      <form id="makelv" className="stack" onSubmit={save}>
        {!n.customer && <Field label="Kunde"><input autoFocus value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} /></Field>}
        <Field label="Bauvorhaben"><input autoFocus={Boolean(n.customer)} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={n.customer ? `z. B. Hofeinfahrt ${n.customer}` : 'z. B. Hofeinfahrt'} /></Field>
        {readable.length + photos.length > 0 && <Field label="Positionen einlesen aus"><select value={f.document_id} onChange={(e) => setF({ ...f, document_id: e.target.value })}><option value="">nichts, ich tippe selbst</option>{[...readable, ...photos].map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}</select></Field>}
        <p className="muted small">Notiz, Fotos und Sprachnachrichten liegen danach unter „Unterlagen“ beim LV. Der Außendienst sieht den Stand weiter mit.</p>
      </form>
    </Modal>
  );
}

function Note({ n, reload }) {
  const { user } = useApp();
  const [chat, setChat] = useState(n.unread > 0);
  const [make, setMake] = useState(false);
  const [run] = useAction();
  const ask = useAsk();
  useEffect(() => { if (chat && n.unread) api.request('POST', `/field-notes/${n.id}/seen`, {}, { track: false }).then(reload).catch(() => {}); }, [chat, n.unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = async (b, msg) => { if (await run(() => api.patch(`/field-notes/${n.id}`, b), msg)) reload(); };
  const done = n.status === 'erledigt';
  const images = n.files.filter((d) => d.mime?.startsWith('image/'));
  const audio = n.files.filter((d) => d.mime?.startsWith('audio/') || (d.mime?.startsWith('video/webm') && /^Sprach/.test(d.filename)));
  const other = n.files.filter((d) => !images.includes(d) && !audio.includes(d));
  const late = n.due_date && !done && n.due_date <= today();
  return (
    <article className={`card fnote ${late ? 'late' : ''}`}>
      <div className="fnote-h">
        <div className="fnote-w"><b className="fnote-t">{n.topic}{n.customer && `: ${n.customer}`}</b>
          <div className="muted small">{n.mine ? 'von Ihnen' : n.author_name || 'ehemaliger Mitarbeiter'} · {fmtDateTime(utc(n.created_at))}{n.assignee_name && !done && ` · ${n.assignee_id === user.id ? 'Sie kümmern sich' : `${n.assignee_name} kümmert sich`}`}</div></div>
        {n.due_date && !done && <Badge color={late ? 'red' : 'gray'}>{dueText(n.due_date)}</Badge>}
        <Badge color={NOTE_STATUS[n.status].color}>{NOTE_STATUS[n.status].label}</Badge>
        <Menu title="Weitere Aktionen" className="ghost sm" items={[
          n.customer_phone && { label: `Kunde anrufen: ${n.customer_phone}`, icon: 'phone', href: `tel:${n.customer_phone}` },
          !n.mine && n.author_phone && { label: `${n.author_name} anrufen`, icon: 'phone', href: `tel:${n.author_phone}` },
          done && { label: 'Wieder öffnen', icon: 'refresh', onClick: () => patch({ status: 'offen' }) },
          (n.mine || user.role === 'admin') && !n.project_id && { label: 'Löschen', icon: 'trash', danger: true, onClick: async () => { if (await ask({ title: 'Übergabe löschen?', text: 'Text, Fotos und Sprachnachrichten werden gelöscht.', ok: 'Löschen', danger: true })) { if (await run(() => api.del(`/field-notes/${n.id}`), 'Gelöscht')) reload(); } } },
        ]} />
      </div>
      {n.text && <p className="notetext">{n.text}</p>}
      {images.length > 0 && <div className="fnote-pics">{images.map((d) => <a key={d.id} href={docUrl(d.id)} target="_blank" rel="noreferrer"><FieldImage id={d.id} name={d.filename} /></a>)}</div>}
      {(audio.length > 0 || other.length > 0) && <div className="row">{audio.map((d) => <VoicePlayer key={d.id} src={docUrl(d.id, false)} name={d.filename} />)}{other.map((d) => <a key={d.id} className="btn sm" href={docUrl(d.id)} target="_blank" rel="noreferrer"><Icon name="file" size={15} /> {d.filename}</a>)}</div>}
      <div className="row fnote-act">
        {n.project_id ? <Link className="btn sm" to={`/projekte/${n.project_id}`}><Icon name="folder" size={15} /> {n.project_name}{n.project_phase && <Badge color={n.project_phase.color}>{n.project_phase.label}</Badge>}</Link> : !done && !n.mine && <button className={`btn sm ${n.topic === 'Angebot machen' ? 'primary' : ''}`} onClick={() => setMake(true)}>LV daraus machen</button>}
        {!done && !n.mine && !n.assignee_id && <button className="btn sm" onClick={() => patch({ assignee_id: user.id }, 'Übernommen')}>Ich kümmere mich</button>}
        {!done && !n.mine && <button className="btn sm" onClick={() => patch({ status: 'erledigt' }, 'Erledigt')}><Icon name="check" size={15} /> Erledigt</button>}
        <button className={`btn sm ${n.unread ? 'soft' : 'ghost'}`} aria-expanded={chat} onClick={() => setChat(!chat)}>{n.mine ? 'Nachricht ans Büro' : 'Rückfrage'}{n.messages.length > 0 && ` (${n.messages.length})`}{n.unread > 0 && <b className="cnt">{n.unread}</b>}</button>
      </div>
      {chat && <Chat messages={n.messages.map((m) => ({ ...m, sender: m.user_id === user.id ? 'ich' : 'x', who: m.name }))} me="ich" other="" empty="Kurz nachfragen, statt hinterherzutelefonieren." onSend={async (text) => { const r = await run(() => api.post(`/field-notes/${n.id}/messages`, { text })); if (r) reload(); return r; }} />}
      {make && <MakeLv n={n} onClose={() => setMake(false)} onDone={reload} />}
    </article>
  );
}

/** Bild über fetch laden, damit es auch in der Testversion ohne Server erscheint. */
function FieldImage({ id, name }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let u; let off = false; fetch(docUrl(id)).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && !off) { u = URL.createObjectURL(b); setSrc(u); } }).catch(() => {}); return () => { off = true; if (u) URL.revokeObjectURL(u); }; }, [id]);
  return src ? <img src={src} alt={name} /> : <span className="fnote-load" />;
}

export default function FieldNotes() {
  const { user, openFieldNote, fieldTick, refreshCounts } = useApp();
  const outside = user.role === 'aussendienst';
  const [tab, setTab] = useState(outside ? 'mine' : 'offen');
  const url = { offen: '/field-notes', mine: '/field-notes?mine=1', done: `/field-notes?done=1${outside ? '&mine=1' : ''}` }[tab];
  const { data, reload } = useLoad(url, [tab, fieldTick]);
  const refresh = async () => { await reload(); refreshCounts?.(); };
  const tabs = [...(outside ? [['mine', 'Meine offenen'], ['offen', 'Alle offenen']] : [['offen', 'Offen'], ['mine', 'Von mir']]), ['done', 'Erledigt']];
  return (
    <div className="page narrowpage">
      <div className="head"><div><h1>Übergaben</h1><p className="muted">{outside ? 'Was Sie ans Büro geschickt haben und wie weit es ist.' : 'Was der Außendienst von unterwegs schickt.'}</p></div><button className="btn primary" onClick={() => openFieldNote()}><Icon name="send" /> Ans Büro</button></div>
      <div className="row scrollx" style={{ gap: 6, marginBottom: 12 }}>{tabs.map(([k, l]) => <button key={k} className={`pill ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {data?.map((n) => <Note key={n.id} n={n} reload={refresh} />)}
      {!data?.length && <div className="card"><Empty>{!data ? 'Lade …' : tab === 'done' ? 'Noch nichts erledigt.' : outside ? 'Nichts offen. Foto oder Sprachnachricht genügt, das Büro macht den Rest.' : 'Keine offenen Übergaben.'}</Empty></div>}
    </div>
  );
}
