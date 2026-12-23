// Aufträge: Was muss bestellt werden, was kommt wann?
import { Link } from 'react-router-dom';
import { Badge, Empty, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { ORDER_STATUS, orderLabel } from '../../../shared/order.js';
import { fmtDate } from '../../../shared/format.js';

const dayWord = (iso) => { const d = Math.round((new Date(`${iso}T00:00`) - new Date(new Date().toDateString())) / 864e5); return d === 0 ? 'heute' : d === 1 ? 'morgen' : d === -1 ? 'gestern' : d < 0 ? `seit ${-d} Tagen` : d < 7 ? new Date(`${iso}T00:00`).toLocaleDateString('de-DE', { weekday: 'long' }) : fmtDate(iso); };

/** Eine Zeile je laufendem Auftrag – auch in der Übersicht verwendet. */
export function OrderRow({ p }) {
  const g = p.progress;
  return (
    <Link to={`/projekte/${p.id}?tab=auftrag`} className={`todo ${g.color === 'red' ? 'hot' : ''}`}>
      <span className="todo-ico"><Icon name={g.step === 'bestellen' ? 'box' : g.step === 'mangel' ? 'alert' : 'truck'} /></span>
      <span className="grow"><b>{p.name}</b><span className="muted small">{p.customer_name || 'ohne Kunde'}{p.owner_name ? ` · ${p.owner_name}` : ''}</span></span>
      <span className="todo-step"><b>{g.label}</b>{g.total > 0 && !g.label.includes(' von ') && <span className="muted small">{g.done} von {g.total} geliefert</span>}</span>
      <Icon name="arrow" size={18} className="muted" />
    </Link>
  );
}
export default function Orders() {
  const { data } = useLoad('/orders');
  if (!data) return <div className="page muted">Lade …</div>;
  return (
    <div className="page">
      <div className="head"><h1>Aufträge</h1></div>
      {!data.projects.length && <div className="card"><Empty>Keine laufenden Aufträge.<br />Sobald ein Kunde zusagt, bereitet Emca hier die Bestellungen vor.</Empty></div>}
      {data.deliveries.length > 0 && <div className="card" style={{ padding: 0 }}>
        <div className="listhead"><h2>Lieferungen</h2></div>
        {data.deliveries.map((o) => (
          <Link key={o.id} to={`/lieferung/${o.id}`} className={`todo ${o.late ? 'hot' : ''}`}>
            <span className="dayblock"><b>{o.delivery_date ? dayWord(o.delivery_date) : 'offen'}</b>{o.delivery_date && dayWord(o.delivery_date) !== fmtDate(o.delivery_date) && <small>{fmtDate(o.delivery_date)}</small>}</span>
            <span className="grow"><b>{o.project_name}</b><span className="muted small">{[o.supplier_name, o.site || o.customer_name].filter(Boolean).join(' · ')}</span></span>
            <span className="todo-step">{o.late ? <Badge color="red">überfällig</Badge> : <Badge color={ORDER_STATUS[o.status].color}>{orderLabel(o)}</Badge>}</span>
            <Icon name="arrow" size={18} className="muted" />
          </Link>
        ))}
      </div>}
      {data.projects.length > 0 && <div className="card" style={{ padding: 0 }}><div className="listhead"><h2>Laufende Aufträge</h2><Badge>{data.projects.length}</Badge></div>{data.projects.map((p) => <OrderRow key={p.id} p={p} />)}</div>}
    </div>
  );
}
