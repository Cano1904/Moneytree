// LV nur ansehen: für Mitarbeiter ohne Einkaufspreise
import { fmtEUR, fmtQty } from '../../../shared/format.js';
import { Empty, useLoad } from './ui.jsx';

export default function LvReadOnly({ lvId }) {
  const { data } = useLoad(`/lvs/${lvId}`);
  if (!data) return <div className="muted">Lade …</div>;
  return <div className="card" style={{ padding: 0 }}>{data.positions.length ? data.positions.map((p) => <div key={p.id} className="suprow"><span className="muted small roz">{p.oz}</span><div className="grow">{p.pos_type === 'T' ? <b>{p.short_text}</b> : p.short_text}<small>{p.qty !== null ? `${fmtQty(p.qty)} ${p.unit || ''}` : p.pos_type === 'T' ? '' : 'Menge offen'}</small></div>{p.calc?.total ? <b className="nowrap">{fmtEUR(p.calc.total)}</b> : null}</div>) : <Empty>Keine Positionen.</Empty>}</div>;
}
