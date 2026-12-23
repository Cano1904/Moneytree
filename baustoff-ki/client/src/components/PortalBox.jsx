// Anfrage aus dem Kundenportal: Stand und Rückfragen direkt am LV
import { useState } from 'react';
import { api } from '../api.js';
import { useAction, useLoad } from './ui.jsx';
import { useApp } from '../App.jsx';
import Chat from '../portal/Chat.jsx';
import { fmtDate } from '../../../shared/format.js';

export default function PortalBox({ project }) {
  const { data: d, setData } = useLoad(`/projects/${project.id}/portal`, [project.updated_at]);
  const [open, setOpen] = useState(false);
  const [run] = useAction();
  const { refreshCounts } = useApp();
  if (!d) return null;
  const toggle = () => { setOpen(!open); if (!open && d.unread) api.request('POST', `/projects/${project.id}/portal/seen`, {}, { track: false }).then(() => { setData({ ...d, unread: 0 }); refreshCounts?.(); }).catch(() => {}); };
  const state = d.won ? 'Der Kunde hat zugesagt.' : !d.open ? 'Der Kunde hat die Anfrage abgeschlossen.' : d.published ? `Angebot ist für den Kunden sichtbar seit ${fmtDate(d.submitted_at)}.` : 'Der Kunde sieht Ihre Preise erst, wenn Sie das Angebot senden oder freigeben.';
  return (
    <div className={`callout portalbox ${d.won ? 'good' : ''}`}>
      <div className="row between"><span className="grow"><b>Anfrage über das Kundenportal.</b> {state}{d.desired_date && ` Lieferung gewünscht ab ${fmtDate(d.desired_date)}.`}</span>
        <button className="btn sm" aria-expanded={open} onClick={toggle}>Rückfragen{d.messages.length > 0 && ` (${d.messages.length})`}{d.unread > 0 && <b className="cnt">{d.unread}</b>}</button></div>
      {open && <Chat messages={d.messages} me="haendler" other={project.contact_name || 'Kunde'} onSend={async (text) => { const r = await run(() => api.post(`/projects/${project.id}/portal/messages`, { text })); if (r) setData(r); return r; }} />}
    </div>
  );
}
