// Auftragsbörse: öffentliche LVs, Aufträge und Dienstleistungen. Drei Ansichten: ohne Konto, als Kunde, als Mitarbeiter.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, download } from '../api.js';
import { Badge, Empty, Field, Modal, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { TENDER_KIND } from '../../../shared/tender.js';
import { fmtDate, fmtQty } from '../../../shared/format.js';

const daysLeft = (iso) => Math.round((new Date(`${iso}T00:00`) - new Date(new Date().toDateString())) / 864e5);
const until = (iso) => { const d = daysLeft(iso); return d === 0 ? 'nur noch heute' : d === 1 ? 'noch 1 Tag' : d <= 14 ? `noch ${d} Tage` : `bis ${fmtDate(iso)}`; };
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function Wrap({ role, children }) { return role === 'team' ? <div className="page">{children}</div> : children; }

export default function Tenders({ role = 'gast' }) {
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const { data } = useLoad(`/public/tenders?kind=${kind}&q=${encodeURIComponent(q)}`, [kind, q]);
  const mine = useLoad(role === 'kunde' ? '/portal/my-bids' : null);
  const reported = useLoad(role === 'team-admin' ? '/tenders/reported' : null);
  const post = role === 'gast' ? '/registrieren' : '/neu?art=auftrag';
  return (
    <Wrap role={role.startsWith('team') ? 'team' : role}>
      <div className="head">
        <div><h1>Auftragsbörse</h1><p className="muted">{role.startsWith('team') ? 'Kunden suchen hier öffentlich nach Material, Bauleistungen und Diensten.' : 'Material, Bauaufträge und Dienstleistungen öffentlich ausschreiben oder selbst anbieten.'}</p></div>
        {!role.startsWith('team') && <Link className="btn primary" to={post}><Icon name="plus" /> Auftrag einstellen</Link>}
      </div>
      {reported.data?.length > 0 && <div className="callout warn" style={{ marginBottom: 14 }}><b>Gemeldet:</b> {reported.data.map((x) => <Link key={x.code} to={`/boerse/${x.code}`} style={{ marginRight: 12 }}>{x.title} ({x.reports.length})</Link>)}</div>}
      {mine.data?.length > 0 && <>
        <h2 className="psec" style={{ marginTop: 0 }}>Meine Angebote</h2>
        <div className="card plist" style={{ marginBottom: 22 }}>{mine.data.map((b) => (
          <Link key={b.token} className="suprow" to={`/angebot/${b.token}`} style={{ color: 'var(--text)' }}><span className="grow"><b>{b.title}</b><small>{b.region}</small></span>{b.unread > 0 && <b className="cnt">{b.unread}</b>}
            {b.won ? <Badge color="green">Zuschlag</Badge> : ['vergeben', 'beendet'].includes(b.request_status) ? <Badge color="gray">beendet</Badge> : b.status === 'abgegeben' ? <Badge color="blue">abgegeben</Badge> : b.status === 'abgesagt' ? <Badge color="gray">abgesagt</Badge> : <Badge color="yellow">noch nicht abgegeben</Badge>}</Link>
        ))}</div></>}
      <div className="filterbar">
        <div className="row scrollx" style={{ gap: 6 }}>{[['', 'Alle'], ...Object.entries(TENDER_KIND).map(([k, v]) => [k, v.label])].map(([k, l]) => <button key={k} className={`pill ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
        <span className="grow" />
        <input className="lvsearch" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="PLZ, Ort oder Stichwort" aria-label="Auftragsbörse durchsuchen" />
      </div>
      <div className="card plist">
        {data?.map((t) => (
          <Link key={t.code} to={`/boerse/${t.code}`} className="preq tender">
            <span className="grow"><b>{t.title}</b><span className="muted small"><Icon name="pin" size={13} /> {t.region} · {TENDER_KIND[t.kind].label} · {pl(t.positions, 'Position', 'Positionen')}</span>{t.text && <span className="tender-text">{t.text}</span>}</span>
            {t.own && <Badge color="blue">von Ihnen</Badge>}
            <span className={`tender-left ${daysLeft(t.deadline) <= 2 ? 'late' : ''}`}>{until(t.deadline)}</span>
          </Link>
        ))}
        {!data?.length && <Empty>{!data ? 'Lade …' : q || kind ? 'Nichts gefunden. Andere Suche probieren.' : <>Zurzeit ist nichts ausgeschrieben.{!role.startsWith('team') && <><br /><Link className="btn" style={{ marginTop: 12 }} to={post}>Ersten Auftrag einstellen</Link></>}</>}</Empty>}
      </div>
    </Wrap>
  );
}

function BidForm({ code, user, onClose }) {
  const [f, setF] = useState({ name: user?.company || user?.name || '', contact: user?.name || '', email: user?.email || '', phone: user?.phone || '' });
  const [run, busy] = useAction();
  const nav = useNavigate();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const go = async (e) => { e.preventDefault(); const r = await run(() => api.post(`/public/tenders/${code}/bid`, f)); if (r) nav(`/angebot/${r.token}`, { state: { neu: true } }); };
  return (
    <Modal title="Angebot abgeben" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" form="bidform" disabled={busy}>Weiter zu den Preisen <Icon name="arrow" /></button></>}>
      <form id="bidform" className="stack" onSubmit={go}>
        <Field label="Ihre Firma"><input required autoFocus value={f.name} onChange={set('name')} autoComplete="organization" /></Field>
        <Field label="Ansprechpartner"><input required value={f.contact} onChange={set('contact')} autoComplete="name" /></Field>
        <div className="grid g2"><Field label="E-Mail"><input required type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field><Field label="Telefon (optional)"><input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field></div>
        <p className="muted small">Der Auftraggeber sieht diese Angaben, sobald Sie ein Angebot abgeben oder etwas fragen. Seine Kontaktdaten bekommen Sie mit der Zusage.</p>
      </form>
    </Modal>
  );
}

export function Tender({ role = 'gast', user }) {
  const { code } = useParams();
  const { data: t, error } = useLoad(`/public/tenders/${code}`);
  const [bid, setBid] = useState(false);
  const [run, busy] = useAction();
  const ask = useAsk();
  const nav = useNavigate();
  const team = role.startsWith('team');
  if (error) return <Wrap role={team ? 'team' : role}><div className="card"><Empty>Diese Ausschreibung ist nicht mehr offen.<br /><Link className="btn" style={{ marginTop: 12 }} to="/boerse">Zur Auftragsbörse</Link></Empty></div></Wrap>;
  if (!t) return <Wrap role={team ? 'team' : role}><div className="muted">Lade …</div></Wrap>;
  let last = null;
  const reports = t.reports ? JSON.parse(t.reports) : [];
  const take = async () => { const r = await run(() => api.post(`/tenders/${code}/take`), 'LV angelegt'); if (r) nav(`/projekte/${r.project_id}?tab=lv`); };
  const block = async () => { if (await ask({ title: 'Ausschreibung sperren?', text: 'Sie verschwindet sofort aus der Auftragsbörse und kann nicht erneut eingestellt werden.', ok: 'Sperren', danger: true })) { if (await run(() => api.post(`/tenders/${code}/block`), 'Gesperrt')) nav('/boerse'); } };
  const report = async () => { const text = await ask({ title: 'Ausschreibung melden', text: 'Der Betreiber prüft den Hinweis.', input: 'Was stimmt nicht?', ok: 'Melden' }); if (text) run(() => api.post(`/public/tenders/${code}/report`, { text }), 'Danke, der Hinweis ist angekommen'); };
  const action = t.own ? <Link className="btn primary" to={`/lv/${t.request_id}?schritt=haendler`}>Zu Ihrer Ausschreibung</Link>
    : team ? (t.project_id ? <Link className="btn primary" to={`/projekte/${t.project_id}`}>LV öffnen</Link> : <button className="btn primary" disabled={busy} onClick={take}><Icon name="folder" /> Als LV übernehmen</button>)
      : <button className="btn primary" onClick={() => setBid(true)}><Icon name="euro" /> Angebot abgeben</button>;
  return (
    <Wrap role={team ? 'team' : role}>
      <div className="phead">
        <div className="grow"><div className="row crumbs small"><Link to="/boerse">Auftragsbörse</Link><Badge color="gray">{TENDER_KIND[t.kind].label}</Badge></div><h1>{t.title}</h1></div>
        {action}
      </div>
      {reports.length > 0 && <div className="callout warn row between" style={{ marginBottom: 14 }}><span><b>Gemeldet:</b> {reports.map((r) => r.text).join(' · ')}</span><button className="btn sm danger-solid" onClick={block}>Sperren</button></div>}
      <div className="card pinfo portal-info">
        <dl><dt>Ort</dt><dd>{t.region}</dd><dt>Angebote</dt><dd>bis {fmtDate(t.deadline)} ({until(t.deadline)})</dd>{t.desired_date && <><dt>Beginn / Lieferung ab</dt><dd>{fmtDate(t.desired_date)}</dd></>}</dl>
        {t.text && <p className="notetext">{t.text}</p>}
      </div>
      <div className="card plist" style={{ marginTop: 14 }}>
        {t.positions.map((p) => { const h = p.title_path && p.title_path !== last ? <div key={`t${p.id}`} className="ptitle">{p.title_path}</div> : null; last = p.title_path; return [h, p.pos_type === 'T' ? <div key={p.id} className="ppos note muted small">{p.short_text}</div>
          : <div key={p.id} className="ppos"><span className="ppos-oz muted small">{p.oz}</span><div className="ppos-text"><b>{p.short_text}</b>{p.long_text && <div className="muted small notetext">{p.long_text}</div>}</div><b className="ppos-qty mono">{p.unit === 'psch' ? 'pauschal' : p.qty === null ? 'Menge offen' : `${fmtQty(p.qty)} ${p.unit || ''}`}</b></div>]; })}
      </div>
      <div className="row between" style={{ marginTop: 14 }}>
        {t.has_file ? <button className="btn" onClick={() => run(() => download(`/public/tenders/${code}/file`, 'LV'))}><Icon name="download" size={16} /> Original-LV</button> : <span />}
        {user?.role === 'admin' ? (!reports.length && <button className="btn ghost danger" onClick={block}>Sperren</button>) : !t.own && <button className="linkbtn small" onClick={report}>Melden</button>}
      </div>
      {bid && <BidForm code={code} user={user} onClose={() => setBid(false)} />}
    </Wrap>
  );
}
