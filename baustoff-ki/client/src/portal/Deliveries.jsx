// Nach der Zusage: Was ist bestellt, was kommt wann, was ist schon da?
import { download } from '../api.js';
import { Badge } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { ORDER_STATUS } from '../../../shared/order.js';
import { fmtDate, fmtQty } from '../../../shared/format.js';

export default function Deliveries({ q, run }) {
  const list = q.deliveries;
  if (!list.length) return <div className="card pdeliv"><h2>Ihre Lieferung</h2><p className="muted">{q.house} bereitet die Bestellung vor. Sobald das Material bestellt ist, sehen Sie hier den Liefertermin.</p></div>;
  const done = list.filter((o) => o.status === 'geliefert').length;
  return (
    <div className="card pdeliv">
      <div className="row between"><h2>Ihre Lieferung</h2><span className="muted">{done === list.length ? 'alles geliefert' : list.length > 1 ? `${done} von ${list.length} Lieferungen da` : ''}</span></div>
      {list.map((o, n) => (
        <details key={o.id} open={list.length === 1}>
          <summary><b>{list.length > 1 ? `Lieferung ${n + 1}` : 'Material'}</b> <span className="muted small">{o.items.length} {o.items.length === 1 ? 'Position' : 'Positionen'}</span><span className="grow" />
            <span className="small">{o.status === 'geliefert' ? (o.delivered_at ? `am ${fmtDate(o.delivered_at)}` : '') : o.delivery_date ? `kommt am ${fmtDate(o.delivery_date)}` : 'Termin folgt'}</span><Badge color={ORDER_STATUS[o.status].color}>{ORDER_STATUS[o.status].label}</Badge></summary>
          <div className="orderitems">{o.items.map((i, k) => <div key={k}><span className="grow">{i.text}</span><span className="nowrap">{fmtQty(i.qty)} {i.unit}{o.status === 'teilweise' && i.open > 0 ? <small className="muted"> ({fmtQty(i.open)} fehlen noch)</small> : null}</span></div>)}</div>
          {o.slips.map((s) => <button key={s.id} type="button" className="btn sm" onClick={() => run(() => download(`/portal/requests/${q.id}/deliveries/${s.id}/pdf`, 'Lieferschein.pdf'), 'Lieferschein gespeichert')}><Icon name="download" size={15} /> Lieferschein {fmtDate(s.created_at)}</button>)}
        </details>
      ))}
    </div>
  );
}
