// Glocke mit Zähler, Meldungsseite und Schalter für Mitteilungen auf diesem Gerät
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { currentSub, pushOff, pushOn, pushRenew, pushSupport } from '../push.js';
import { fmtDateTime } from '../../../shared/format.js';
import { Empty, useAction, useLoad } from './ui.jsx';
import Icon from './Icon.jsx';

const ICON = { uebergabe: 'inbox', projekt: 'folder', anfrage: 'inbox', zusage: 'check', absage: 'x', nachricht: 'mail', angebot: 'euro', lieferung: 'truck', mangel: 'alert', termin: 'clock', passwort: 'lock' };

export function Bell() {
  const { pathname } = useLocation();
  const { data, reload } = useLoad('/notifications', [pathname]);
  useEffect(() => {
    pushRenew();
    const look = () => { if (document.visibilityState === 'visible') reload(); };
    const t = setInterval(look, 120e3);
    document.addEventListener('visibilitychange', look);
    navigator.serviceWorker?.addEventListener('message', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); navigator.serviceWorker?.removeEventListener('message', look); };
  }, [reload]);
  const n = data?.unread || 0;
  return <Link to="/meldungen" className="iconbtn bell" title="Meldungen" aria-label={n ? `Meldungen, ${n} neu` : 'Meldungen'}><Icon name="bell" />{n > 0 && <b className="cnt">{n > 99 ? '99+' : n}</b>}</Link>;
}

export default function Notifications() {
  const { data, reload } = useLoad('/notifications');
  const nav = useNavigate();
  const open = async (n) => { if (!n.read_at) await api.request('POST', '/notifications/read', { id: n.id }, { track: false }).catch(() => {}); if (n.url && n.url !== '/meldungen') nav(n.url); else reload(); };
  return (
    <div className="page narrowpage stack">
      <div className="head" style={{ marginBottom: 0 }}><h1>Meldungen</h1>{data?.unread > 0 && <button className="btn" onClick={async () => { await api.request('POST', '/notifications/read', {}, { track: false }).catch(() => {}); reload(); nav('/meldungen', { replace: true }); }}>Alle gelesen</button>}</div>
      <PushToggle />
      <div className="card" style={{ padding: 0 }}>
        {data?.list.length ? data.list.map((n) => (
          <button key={n.id} type="button" className={`todo notif ${n.read_at ? '' : 'new'}`} onClick={() => open(n)}>
            <span className="todo-ico"><Icon name={ICON[n.kind] || 'bell'} /></span>
            <span className="grow"><b>{n.title}</b>{n.text && <span className="muted small">{n.text}</span>}<span className="muted small">{fmtDateTime(n.created_at)}</span></span>
            {!n.read_at && <i className="newdot" aria-label="neu" />}
          </button>
        )) : <Empty>{data ? 'Noch keine Meldungen.' : 'Lade …'}</Empty>}
      </div>
    </div>
  );
}

export function PushToggle() {
  const [on, setOn] = useState(null);
  const [state, setState] = useState(pushSupport());
  const [run, busy] = useAction();
  useEffect(() => { currentSub().then((s) => setOn(Boolean(s) && window.Notification?.permission === 'granted')); }, []);
  const flip = async () => {
    const ok = await run(async () => { await (on ? pushOff() : pushOn()); return true; }, on ? 'Mitteilungen sind aus' : 'Mitteilungen sind an');
    setState(pushSupport());
    if (ok) setOn(!on);
  };
  if (state === 'test' || on === null) return null;
  const hint = { iphone: 'Auf dem iPhone geht das, sobald Emca auf dem Home-Bildschirm liegt: in Safari unten auf Teilen tippen, dann „Zum Home-Bildschirm“, und Emca von dort öffnen.', gesperrt: 'Mitteilungen sind für Emca gesperrt. Bitte in den Einstellungen des Geräts oder Browsers erlauben.', nein: 'Dieser Browser kann keine Mitteilungen empfangen.' }[state];
  return (
    <div className="card row pushrow">
      <Icon name="bell" size={22} />
      <div className="grow"><b>Mitteilungen auf diesem Gerät</b><div className="muted small">{hint || (on ? 'Sie bekommen neue Meldungen sofort aufs Display.' : 'Neues sofort aufs Display bekommen, auch wenn Emca zu ist.')}</div></div>
      {!hint && (on ? <><button className="btn sm" disabled={busy} onClick={() => run(() => api.post('/push/test'), 'Probe ist unterwegs')}>Probe senden</button><button className="btn sm" disabled={busy} onClick={flip}>Ausschalten</button></> : <button className="btn primary" disabled={busy} onClick={flip}>Einschalten</button>)}
    </div>
  );
}
