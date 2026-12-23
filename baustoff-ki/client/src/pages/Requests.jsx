// Alle Lieferantenanfragen über alle LVs: Wer muss noch antworten?
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Empty, Modal, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { RequestView } from '../components/RequestDialog.jsx';
import { REQUEST_STATUS, requestStatusLabel } from '../../../shared/status.js';
import { fmtDate } from '../../../shared/format.js';
import { useApp } from '../App.jsx';

const FILTERS = [['waiting=1', 'Warten auf Antwort'], ['status=vorbereitet', 'Noch nicht gesendet'], ['', 'Alle']];

export default function Requests() {
  const [status, setStatus] = useState(FILTERS[0][0]);
  const { data, reload } = useLoad(`/requests${status ? `?${status}` : ''}`, [status]);
  const [open, setOpen] = useState(null);
  const { refreshCounts } = useApp();
  const close = () => { setOpen(null); reload(); refreshCounts?.(); };
  return (
    <div className="page">
      <div className="head"><h1>Offene Anfragen</h1></div>
      <div className="row" style={{ marginBottom: 12 }}>{FILTERS.map(([v, l]) => <button key={l} className={`pill ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
      {data?.length ? data.map((r) => (
        <div key={r.id} className="card reqcard">
          <div className="grow">
            <div className="row"><b style={{ fontSize: 15 }}>{r.supplier_name}</b><Badge color={REQUEST_STATUS.find((x) => x.id === r.status)?.color}>{requestStatusLabel(r.status)}</Badge></div>
            <div className="small"><Link to={`/projekte/${r.project_id}?tab=lieferanten`}>{r.project_name}</Link> <span className="muted">· {r.items} {r.items === 1 ? 'Position' : 'Positionen'}{r.missing ? `, ${r.missing} ohne Preis` : ''}{r.sent_at ? ` · angefragt am ${fmtDate(r.sent_at)}` : ''}</span></div>
          </div>
          <div className="row">
            {r.supplier_phone && <a className="btn" href={`tel:${r.supplier_phone}`} aria-label={`${r.supplier_name} anrufen`}><Icon name="phone" size={16} /><span className="hide-mobile">{r.supplier_phone}</span></a>}
            <button className={`btn ${r.status === 'vorbereitet' ? 'primary' : ''}`} onClick={() => setOpen(r)}>{r.status === 'vorbereitet' ? 'Ansehen & senden' : r.missing ? 'Preise eintippen' : 'Ansehen'}</button>
          </div>
        </div>
      )) : <div className="card"><Empty>{!data ? 'Lade …' : status === FILTERS[0][0] ? 'Sie warten auf keine Antwort.' : 'Keine Anfragen in dieser Ansicht.'}</Empty></div>}
      {open && <Modal title={`Anfrage an ${open.supplier_name}`} wide onClose={close}><RequestView id={open.id} projectId={open.project_id} mode={open.status !== 'vorbereitet' && open.missing ? 'telefon' : undefined} onDone={close} /></Modal>}
    </div>
  );
}
