// Übersicht: eine Arbeitsliste mit genau einem nächsten Schritt je LV, dazu die wichtigsten Zahlen
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Badge, useAction, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../App.jsx';
import { PHASES } from '../../../shared/status.js';
import { NOTE_STATUS } from '../../../shared/fieldNote.js';
import { fmtEUR, fmtDate } from '../../../shared/format.js';
import { OrderRow } from './Orders.jsx';

const STEP_ICON = { lv: 'upload', preise: 'euro', warten: 'clock', angebot: 'file', angebot_neu: 'refresh', senden: 'send', nachfassen: 'phone' };
const dayDiff = (iso) => Math.round((new Date(`${iso}T00:00`) - new Date(new Date().toDateString())) / 864e5);
const when = (iso) => { const d = dayDiff(iso); return d < -1 ? `seit ${-d} Tagen überfällig` : d === -1 ? 'gestern fällig' : d === 0 ? 'heute' : d === 1 ? 'morgen' : d < 7 ? `in ${d} Tagen` : fmtDate(iso); };

export default function Dashboard() {
  const { data, reload } = useLoad('/dashboard');
  const { user, openNewLv, openFieldNote, fieldTick, isAdmin, refreshCounts, canEk } = useApp();
  const outside = user.role === 'aussendienst';
  const notes = useLoad(outside ? '/field-notes?mine=1' : '/field-notes', [fieldTick]);
  const nav = useNavigate();
  const [run, busy] = useAction();
  const [over, setOver] = useState(false);
  const [mine, setMine] = useState(false);
  const [all, setAll] = useState(false);
  if (!data) return <div className="page muted">Lade …</div>;
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const empty = !Object.keys(data.statusCounts).length;
  const list = (canEk ? data.todo : []).filter((p) => !mine || p.owner_id === user.id);
  const act = list.filter((p) => !p.step.waiting || p.late);
  const wait = list.filter((p) => p.step.waiting && !p.late);
  const shown = all ? act : act.slice(0, 8);
  const field = (notes.data || []).filter((x) => outside || !x.mine);
  const orders = data.orders.projects.filter((p) => !mine || p.owner_id === user.id);
  const orderJobs = !canEk ? 0 : orders.filter((p) => ['bestellen', 'mangel'].includes(p.progress.step)).length;
  const n = Object.fromEntries(data.phases.map((p) => [p.id, p.n]));
  const row = (p) => (
    <Link key={p.id} to={`/projekte/${p.id}?tab=${p.step.tab}`} className={`todo ${p.step.urgent || (p.deadline && dayDiff(p.deadline) <= 1) ? 'hot' : ''}`}>
      <span className="todo-ico"><Icon name={STEP_ICON[p.step.id]} /></span>
      <span className="grow">
        <b>{p.name}</b>
        <span className="muted small">{p.customer_name || 'ohne Kunde'}{p.source === 'portal' && <i className="srcbadge">{p.portal_unread ? `${p.portal_unread} neue ${p.portal_unread === 1 ? 'Nachricht' : 'Nachrichten'}` : 'Kundenportal'}</i>}</span>
      </span>
      <span className="todo-step">
        <b>{p.step.label}</b>
        {p.deadline ? <span className="small" style={{ color: dayDiff(p.deadline) <= 3 ? 'var(--red)' : 'var(--muted)' }}>Abgabe {when(p.deadline)}</span>
          : p.step.id === 'nachfassen' && p.followup ? <span className="muted small">{p.step.urgent ? when(p.followup) : `Nachfassen ${when(p.followup)}`}</span>
            : p.positions && p.missing_prices ? <span className="muted small">{p.positions - p.missing_prices} von {p.positions} Preisen</span> : null}
      </span>
      <Icon name="arrow" size={18} className="muted" />
    </Link>
  );
  return (
    <div className="page">
      <div className={`hero ${over ? 'over' : ''}`} style={{ backgroundImage: 'url(/img/dashboard-yard.jpg)' }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) openNewLv({ file: e.dataTransfer.files[0] }); }}>
        <div className="hero-inner">
          <div>
            <h1>{greet}, {user.name.split(' ')[0]}</h1>
            <p>{over ? 'Datei loslassen – das LV wird eingelesen.' : empty ? 'Laden Sie Ihr erstes LV hoch – Emca liest die Positionen aus.' : act.length ? `${act.length} ${act.length === 1 ? 'LV wartet' : 'LVs warten'} auf Sie.` : orderJobs ? `${orderJobs} ${orderJobs === 1 ? 'Auftrag braucht' : 'Aufträge brauchen'} Sie.` : 'Alles erledigt – im Moment wartet nichts auf Sie.'}</p>
          </div>
          {outside ? <div className="row"><button className="btn primary big-hero" onClick={() => openFieldNote()}><Icon name="send" /> Ans Büro schicken</button><button className="btn big-hero" onClick={() => openNewLv()}>LV hochladen</button></div> : <button className="btn primary big-hero" onClick={() => openNewLv()}><Icon name="upload" /> Neues LV hochladen</button>}
        </div>
      </div>

      {empty ? (
        <div className="card start">
          <h2>So einfach geht’s</h2>
          <ol className="start-steps">
            <li><b>LV hochladen</b><span>PDF, Excel, GAEB oder Foto</span></li>
            <li><b>Preise eintragen</b><span>oder per Klick beim Lieferanten anfragen</span></li>
            <li><b>Angebot senden</b><span>fertiges PDF mit Deckblatt</span></li>
          </ol>
          {isAdmin && <button className="btn" disabled={busy} onClick={async () => { const r = await run(() => api.post('/demo'), 'Beispiele geladen'); if (r) { reload(); refreshCounts?.(); } }}>Erst mit Beispielen ausprobieren</button>}
        </div>
      ) : (
        <>
          <div className="phases">
            {PHASES.filter((p) => p.id !== 'verloren' && (p.id !== 'fertig' || n[p.id])).map((p) => <button key={p.id} onClick={() => nav(`/projekte?phase=${p.id}`)}><b>{n[p.id]}</b><span>{p.id === 'auftrag' ? 'Aufträge' : p.label}</span></button>)}
            {data.openOffers.value > 0 && <button onClick={() => nav('/projekte?phase=kunde')}><b>{fmtEUR(data.openOffers.value)}</b><span>offene Angebote</span></button>}
          </div>
          {field.length > 0 && (
            <div className="card" style={{ padding: 0 }}>
              <div className="listhead"><h2>{outside ? 'Meine Übergaben' : 'Vom Außendienst'}</h2><Link to="/uebergaben">Alle ansehen</Link></div>
              {field.slice(0, 4).map((x) => (
                <Link key={x.id} to="/uebergaben" className="todo"><span className="todo-ico"><Icon name={x.files.some((d) => d.mime?.startsWith('audio')) ? 'mic' : x.files.length ? 'camera' : 'inbox'} /></span><span className="grow"><b>{x.customer || x.topic}</b><span className="muted small">{x.text?.slice(0, 90) || x.topic}</span></span>
                  <span className="todo-step"><b>{x.unread ? 'Neue Antwort' : outside ? (x.assignee_name ? `${x.assignee_name} kümmert sich` : NOTE_STATUS[x.status].label) : x.topic}</b><span className="muted small">{outside ? x.topic : x.assignee_name || x.author_name}</span></span><Icon name="arrow" size={18} className="muted" /></Link>
              ))}
            </div>
          )}
          {orders.length > 0 && <div className="card" style={{ padding: 0 }}>
            <div className="listhead"><h2>Aufträge</h2><Link to="/auftraege">Lieferungen ansehen</Link></div>
            {orders.slice(0, 4).map((p) => <OrderRow key={p.id} p={p} />)}
          </div>}
          {canEk && <div className="card" style={{ padding: 0 }}>
            <div className="listhead"><h2>Das steht an</h2>{data.todo.some((p) => p.owner_id !== user.id) && <label className="row small"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> nur meine</label>}</div>
            {shown.map(row)}
            {!act.length && <div className="empty"><Icon name="check" /> Nichts zu tun.</div>}
            {act.length > shown.length && <button className="btn ghost morebtn" onClick={() => setAll(true)}>{act.length - shown.length} weitere anzeigen</button>}
          </div>}
          {wait.length > 0 && (
            <div className="card" style={{ padding: 0 }}>
              <div className="listhead"><h2>Wartet auf andere</h2><Badge color="gray">{wait.length}</Badge></div>
              {wait.slice(0, 8).map(row)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
