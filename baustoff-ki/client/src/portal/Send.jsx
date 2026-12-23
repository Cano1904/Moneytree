// Schritt 2: Händler auswählen, Link verschicken, nachfragen
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Badge, Field, Menu, copyText, useAsk, useLoad, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { DealerForm } from './Dealers.jsx';
import Chat from './Chat.jsx';
import Publish from './Publish.jsx';
import { BID_STATUS } from '../../../shared/compare.js';
import { fmtDate } from '../../../shared/format.js';
import { TEST } from '../testversion.js';
import { absUrl } from '../links.js';

const inDays = (n) => { const d = new Date(Date.now() + n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const bidLink = (b) => absUrl(`/angebot/${b.token}`);
export const mailText = (q, b, remind) => [
  `Guten Tag${b.contact ? ` ${b.contact}` : ''},`, '',
  remind ? `ich möchte an meine Preisanfrage „${q.name}“ erinnern.` : `ich bitte um Ihr Angebot für „${q.name}“${q.site ? ` (${q.site})` : ''}, ${q.positions.filter((p) => p.pos_type !== 'T').length} Positionen.`,
  q.deadline ? `Abgabe bitte bis ${fmtDate(q.deadline)}.` : null, '', 'Preise bitte direkt hier eintragen, eine Anmeldung ist nicht nötig:', bidLink(b), '', 'Vielen Dank und freundliche Grüße',
].filter((x) => x !== null).join('\n');
const waNumber = (p) => { const n = String(p || '').replace(/[^\d+]/g, ''); return n.startsWith('+') ? n.slice(1) : n.startsWith('00') ? n.slice(2) : n.startsWith('0') ? `49${n.slice(1)}` : ''; };

function LinkActions({ q, b }) {
  const toast = useToast();
  const nav = useNavigate();
  const fresh = b.status === 'offen';
  const text = mailText(q, b, !fresh);
  const share = async () => {
    if (navigator.share && !TEST) { try { await navigator.share({ title: `Preisanfrage ${q.name}`, text }); } catch { /* abgebrochen */ } } else if (await copyText(text)) toast('Text mit Link kopiert', 'ok');
  };
  const copy = async () => { if (await copyText(bidLink(b))) toast('Link kopiert', 'ok'); };
  // In der Testversion gibt es keine echte Adresse: Dort öffnet man die Händlerseite direkt
  if (TEST) return <button className="btn sm soft" onClick={() => nav(`/angebot/${b.token}`)}>Als Händler öffnen</button>;
  return (
    <>
      <a className={`btn sm ${fresh ? 'primary' : ''}`} href={`mailto:${encodeURIComponent(b.email || '')}?subject=${encodeURIComponent(`${fresh ? 'Preisanfrage' : 'Erinnerung Preisanfrage'}: ${q.name}`)}&body=${encodeURIComponent(text)}`}><Icon name="mail" size={15} /> {fresh ? 'Per Mail schicken' : 'Erinnern'}</a>
      <Menu title="Link anders schicken" className="sm" items={[
        { label: 'WhatsApp', icon: 'phone', href: `https://wa.me/${waNumber(b.phone)}?text=${encodeURIComponent(text)}` },
        { label: 'Teilen …', icon: 'send', onClick: share },
        { label: 'Link kopieren', icon: 'copy', onClick: copy },
      ]} />
    </>
  );
}

function BidCard({ q, b, setData, run }) {
  const [chat, setChat] = useState(false);
  const ask = useAsk();
  const st = BID_STATUS[b.status];
  const closed = ['vergeben', 'beendet'].includes(q.status);
  const toggle = () => { setChat(!chat); if (!chat && b.unread) api.post(`/portal/bids/${b.id}/seen`).then(() => setData((d) => ({ ...d, bids: d.bids.map((x) => (x.id === b.id ? { ...x, unread: 0 } : x)) }))).catch(() => {}); };
  return (
    <div className="card pbid">
      <div className="row between">
        <div className="grow"><b>{b.name}</b> <Badge color={st.color}>{st.label}</Badge>
          <div className="muted small">{b.is_house ? 'direkt in Emca zugestellt' : b.is_public ? `aus der Auftragsbörse, Angaben nicht geprüft · ${[b.contact, b.phone, b.email].filter(Boolean).join(' · ')}` : b.status === 'offen' ? 'Bitte noch den Link schicken' : b.status === 'abgegeben' ? `abgegeben am ${fmtDate(b.submitted_at)}` : [b.contact, b.phone || b.email].filter(Boolean).join(' · ')}</div>
          {b.status === 'abgesagt' && b.note && <div className="small">„{b.note}“</div>}
        </div>
        <div className="row">
          {!b.is_house && !b.is_public && !closed && ['offen', 'angesehen'].includes(b.status) && <LinkActions q={q} b={b} />}
          <button className={`btn sm ${b.unread ? 'soft' : ''}`} aria-expanded={chat} onClick={toggle}>Rückfragen{b.messages.length > 0 && ` (${b.messages.length})`}{b.unread > 0 && <b className="cnt">{b.unread}</b>}</button>
          {!b.is_house && !b.is_public && !closed && b.status !== 'abgegeben' && <button className="btn sm ghost" aria-label={`${b.name} entfernen`} onClick={async () => { if (await ask({ title: `${b.name} entfernen?`, text: 'Der verschickte Link funktioniert danach nicht mehr.', ok: 'Entfernen', danger: true })) { const r = await run(() => api.del(`/portal/bids/${b.id}`)); if (r) setData(r); } }}><Icon name="x" size={16} /></button>}
        </div>
      </div>
      {chat && <Chat messages={b.messages} me="kunde" other={b.name} onSend={async (text) => { const r = await run(() => api.post(`/portal/bids/${b.id}/messages`, { text })); if (r) setData(r); return r; }} />}
      {chat && !b.is_house && b.messages.at(-1)?.sender === 'kunde' && <div className="muted small">{b.name} sieht die Nachricht beim nächsten Öffnen des Links. Eilig? Kurz anrufen oder den Link erneut schicken.</div>}
    </div>
  );
}

/** Auswahl beim ersten Versand und zum späteren Ergänzen weiterer Händler */
function Choose({ q, setData, run, onDone }) {
  const { data: list, setData: setList } = useLoad('/portal/dealers');
  const has = (d) => q.bids.some((b) => b.dealer_id === d.id);
  const first = q.status === 'entwurf';
  const houseOpen = !q.bids.some((b) => b.is_house);
  const [house, setHouse] = useState(houseOpen && first);
  const [ids, setIds] = useState([]);
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ deadline: q.deadline || inDays(7), desired_date: q.desired_date || '', site: q.site || '', note: q.note || '' });
  const [busy, setBusy] = useState(false);
  const ask = useAsk();
  if (!list) return <div className="muted">Lade …</div>;
  const n = ids.length + (house ? 1 : 0);
  const missing = q.positions.filter((p) => p.pos_type !== 'T' && p.qty === null).length;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = async () => {
    if (first && missing && !(await ask({ title: 'Ohne Menge verschicken?', text: `Bei ${missing} ${missing === 1 ? 'Position' : 'Positionen'} fehlt die Menge. Dafür bekommen Sie nur Einheitspreise, sie zählen im Vergleich nicht mit.`, ok: 'Trotzdem schicken' }))) return;
    setBusy(true);
    const r = await run(() => api.post(`/portal/requests/${q.id}/send`, { dealers: ids, house, ...f }), 'LV ist bei den Händlern angelegt');
    setBusy(false);
    if (r) { setData(r); onDone?.(); }
  };
  const open = list.filter((d) => !has(d));
  return (
    <div className="grid pgrid">
      <div className="card">
        <h2>{first ? 'Wer soll anbieten?' : 'Weitere Händler anfragen'}</h2>
        <div className="hintlist">
          {houseOpen && <label><input type="checkbox" checked={house} onChange={(e) => setHouse(e.target.checked)} /><span className="grow"><b>{q.house}</b><small>bekommt das LV sofort und direkt</small></span></label>}
          {open.map((d) => <label key={d.id}><input type="checkbox" checked={ids.includes(d.id)} onChange={() => setIds(ids.includes(d.id) ? ids.filter((x) => x !== d.id) : [...ids, d.id])} /><span className="grow"><b>{d.name}</b><small>{d.email || d.phone || 'per Link'}</small></span></label>)}
        </div>
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setAdd(true)}><Icon name="plus" size={16} /> Anderen Händler hinzufügen</button>
        {n === 1 && <p className="muted small">Für einen Vergleich brauchen Sie mindestens zwei Angebote.</p>}
      </div>
      <div className="card stack">
        <h2>Angaben für die Händler</h2>
        <div className="grid g2"><Field label="Preise bis"><input type="date" min={inDays(0)} value={f.deadline} onChange={set('deadline')} /></Field><Field label="Lieferung ab (optional)"><input type="date" min={inDays(0)} value={f.desired_date} onChange={set('desired_date')} /></Field></div>
        <Field label="Baustelle / Lieferort"><input value={f.site} onChange={set('site')} placeholder="Straße, Ort" /></Field>
        <Field label="Hinweis (optional)"><textarea rows={3} value={f.note} onChange={set('note')} placeholder="z. B. Entladung mit Kran, gleichwertige Fabrikate erlaubt" /></Field>
        <button className="btn primary big-cta" disabled={!n || busy || !q.positions.length} onClick={send}><Icon name="send" /> {n ? `LV an ${n} Händler schicken` : 'Händler auswählen'}</button>
      </div>
      {add && <DealerForm onClose={() => setAdd(false)} onSaved={(r) => { const neu = r.find((d) => !list.some((x) => x.id === d.id)); setList(r); if (neu) setIds([...ids, neu.id]); setAdd(false); }} />}
    </div>
  );
}

export default function Send({ q, setData, run }) {
  const [more, setMore] = useState(false);
  const closed = ['vergeben', 'beendet'].includes(q.status);
  if (q.status === 'entwurf') return <div className="stack"><Choose q={q} setData={setData} run={run} /><Publish q={q} setData={setData} /></div>;
  const todo = q.bids.filter((b) => !b.is_house && !b.is_public && b.status === 'offen').length;
  return (
    <div className="stack">
      {todo > 0 && !closed && !TEST && <div className="callout amber"><b>{todo === 1 ? 'Ein Händler braucht noch Ihren Link.' : `${todo} Händler brauchen noch Ihren Link.`}</b> Emca verschickt nichts ohne Sie: Mail oder WhatsApp öffnen sich fertig ausgefüllt, Sie drücken nur noch auf Senden.</div>}
      {!closed && <Publish q={q} setData={setData} />}
      <div>{q.bids.map((b) => <BidCard key={b.id} q={q} b={b} setData={setData} run={run} />)}</div>
      {!closed && (more ? <Choose q={q} setData={setData} run={run} onDone={() => setMore(false)} /> : <div><button className="btn" onClick={() => setMore(true)}><Icon name="plus" size={16} /> Weitere Händler anfragen</button></div>)}
    </div>
  );
}
