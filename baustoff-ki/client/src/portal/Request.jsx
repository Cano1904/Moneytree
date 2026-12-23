// Ein LV des Kunden in drei Schritten: prüfen → an Händler schicken → vergleichen
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, download } from '../api.js';
import { Badge, Menu, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Positions from './Positions.jsx';
import Send from './Send.jsx';
import Compare from './Compare.jsx';
import Deliveries from './Deliveries.jsx';
import { REQUEST_STATUS } from '../../../shared/compare.js';
import { deadlineText } from './Home.jsx';

export default function Request() {
  const { id } = useParams();
  const { data: q, setData, reload } = useLoad(`/portal/requests/${id}`);
  const [sp, setSp] = useSearchParams();
  const { state } = useLocation();
  const [run] = useAction();
  const ask = useAsk();
  const nav = useNavigate();
  const [hideWarn, setHideWarn] = useState(false);
  const given = q?.bids.filter((b) => b.status === 'abgegeben') || [];
  const step = sp.get('schritt') || (!q || q.status === 'entwurf' ? 'lv' : given.length ? 'vergleich' : 'haendler');
  const sent = q && q.status !== 'entwurf';
  // Angebote können jederzeit eintreffen: beim Zurückkehren in die App neu laden
  useEffect(() => { const h = () => { if (document.visibilityState === 'visible') reload(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [reload]);
  useEffect(() => { if (step === 'vergleich' && given.length) api.request('POST', `/portal/requests/${id}/seen`, {}, { track: false }).catch(() => {}); }, [step, given.length, id]);
  if (!q) return <div className="muted">Lade …</div>;
  const go = (s) => { setSp({ schritt: s }, { replace: true }); window.scrollTo(0, 0); };
  const rename = async () => { const name = await ask({ title: 'LV umbenennen', input: 'Name', initial: q.name, ok: 'Speichern' }); if (name) { const r = await run(() => api.patch(`/portal/requests/${id}`, { name })); if (r) setData(r); } };
  const copy = async () => { const r = await run(() => api.post(`/portal/requests/${id}/copy`), 'Kopie angelegt – Mengen anpassen und neu verschicken'); if (r) nav(`/lv/${r.id}`); };
  const remove = async () => { if (await ask({ title: `„${q.name}“ löschen?`, text: sent ? 'Alle Angebote dazu werden gelöscht und die Links der Händler funktionieren nicht mehr.' : 'Das LV wird endgültig gelöscht.', ok: 'Löschen', danger: true })) { if (await run(() => api.del(`/portal/requests/${id}`), 'Gelöscht')) nav('/'); } };
  const close = async () => { if (await ask({ title: 'Ohne Auftrag beenden?', text: 'Die Händler können danach keine Preise mehr abgeben. Die bisherigen Angebote bleiben für Sie sichtbar.', ok: 'Beenden' })) { const r = await run(() => api.post(`/portal/requests/${id}/close`), 'Anfrage beendet'); if (r) setData(r); } };
  const unread = q.bids.reduce((a, b) => a + b.unread, 0);
  const steps = [
    { id: 'lv', label: 'LV prüfen', done: sent },
    { id: 'haendler', label: 'Händler', done: sent, note: unread ? <b className="cnt">{unread}</b> : null },
    { id: 'vergleich', label: 'Vergleich', done: q.status === 'vergeben', note: given.length ? <span className="muted">{given.length}/{q.bids.length}</span> : null },
  ];
  const props = { q, setData, go, run, reload };
  return (
    <>
      <div className="phead">
        <div className="grow">
          <div className="row crumbs small"><Link to="/">Meine LVs</Link><Badge color={REQUEST_STATUS[q.status].color}>{REQUEST_STATUS[q.status].label}</Badge>{q.status === 'angefragt' && q.deadline && <span className="muted">{deadlineText(q.deadline)}</span>}</div>
          <h1>{q.name}</h1>
          {q.site && <div className="muted">{q.site}</div>}
        </div>
        <Menu title="Weitere Aktionen" className="ghost" items={[
          !['vergeben', 'beendet'].includes(q.status) && { label: 'Umbenennen', icon: 'edit', onClick: rename },
          { label: 'Nochmal anfragen', hint: 'Kopie mit gleichen Positionen', icon: 'copy', onClick: copy },
          q.has_file && { label: 'Originaldatei speichern', icon: 'download', onClick: () => run(() => download(`/portal/requests/${id}/file`, q.file_name)) },
          q.status === 'angefragt' && { label: 'Ohne Auftrag beenden', icon: 'x', onClick: close },
          { label: 'Löschen', icon: 'trash', danger: true, onClick: remove },
        ]} />
      </div>
      <nav className="ruler" aria-label="Schritte">{steps.map((s, i) => <button key={s.id} className={`${step === s.id ? 'on' : ''} ${s.done ? 'done' : ''}`} aria-current={step === s.id ? 'step' : undefined} disabled={s.id === 'vergleich' && !sent} onClick={() => go(s.id)}><i>{s.done ? <Icon name="check" size={14} stroke={3} /> : i + 1}</i>{s.label}{s.note}</button>)}</nav>
      {state?.warnings?.length > 0 && !hideWarn && step === 'lv' && <div className="callout warn row" style={{ marginBottom: 14 }}><span className="grow">{state.warnings.join(' ')}</span><button className="btn sm ghost" onClick={() => setHideWarn(true)} aria-label="Hinweis schließen"><Icon name="x" size={16} /></button></div>}
      {step === 'lv' && <Positions {...props} openCalc={Boolean(state?.rechner)} />}
      {step === 'haendler' && <Send {...props} />}
      {q.deliveries && step === 'vergleich' && <Deliveries q={q} run={run} />}
      {step === 'vergleich' && <Compare {...props} copy={copy} />}
    </>
  );
}
