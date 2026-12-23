// Schritt 3: Angebote nebeneinander – ehrlich gerechnet, fehlende Preise fallen auf
import { useMemo, useState } from 'react';
import { api, download } from '../api.js';
import { Empty, useAsk, useIsMobile } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { compareBids } from '../../../shared/compare.js';
import { fmtDate, fmtEUR, fmtNum, fmtQty } from '../../../shared/format.js';

const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;

export default function Compare({ q, setData, go, run, copy }) {
  const [filter, setFilter] = useState('alle');
  const ask = useAsk();
  const isMobile = useIsMobile();
  const bids = useMemo(() => q.bids.filter((b) => b.status === 'abgegeben'), [q.bids]);
  const c = useMemo(() => compareBids(q.positions, bids), [q.positions, bids]);
  if (!bids.length) return <div className="card"><Empty>Noch kein Angebot da.<br />Sobald ein Händler Preise abgibt, stehen sie hier.<br /><button className="btn" style={{ marginTop: 12 }} onClick={() => go('haendler')}>Stand bei den Händlern ansehen</button></Empty></div>;
  const by = Object.fromEntries(bids.map((b) => [b.id, b]));
  // Vollständige Angebote zuerst, danach nach Summe
  const order = [...c.totals].sort((a, b) => Number(b.complete) - Number(a.complete) || a.sum - b.sum);
  const cols = order.map((t) => by[t.id]);
  const best = c.totals.find((t) => t.id === c.best);
  const incomplete = c.totals.some((t) => !t.complete) && bids.length > 1;
  const closed = ['vergeben', 'beendet'].includes(q.status);
  const winner = q.status === 'vergeben' && q.bids.find((b) => b.id === q.awarded_bid_id);
  const wide = c.rows.filter((r) => r.spread >= 20);
  const gaps = c.rows.filter((r) => bids.some((b) => r.cells[b.id].price === null));
  const rows = filter === 'spanne' ? [...wide].sort((a, b) => b.spread - a.spread) : filter === 'fehlt' ? gaps : c.rows;
  const today = new Date().toISOString().slice(0, 10);
  const award = async (t) => {
    const b = by[t.id];
    const text = [`${fmtEUR(t.sum)} netto.`, t.missing && `${pl(t.missing, 'Position hat', 'Positionen haben')} bei diesem Händler keinen Preis.`, b.valid_until && b.valid_until < today && 'Das Angebot ist nicht mehr gültig, bitte vorher nachfragen.', b.is_public && 'Der Betrieb kommt aus der Auftragsbörse und bekommt mit der Zusage Ihre Kontaktdaten. Seine Angaben hat niemand geprüft.', 'Alle anderen Händler sehen danach, dass anders entschieden wurde.'].filter(Boolean).join('\n');
    if (!(await ask({ title: `${b.name} zusagen?`, text, ok: 'Zusagen' }))) return;
    const r = await run(() => api.post(`/portal/requests/${q.id}/award`, { bid_id: t.id }), 'Zusage gespeichert');
    if (r) { setData(r); window.scrollTo(0, 0); }
  };
  const cell = (r, b) => {
    const x = r.cells[b.id];
    if (x.price === null) return <span className="gap">fehlt</span>;
    return <><b>{fmtNum(x.price)}</b><small>{x.total !== null && r.counts ? fmtNum(x.total) : 'EP'}</small></>;
  };
  const extraNote = (r, b) => { const x = r.cells[b.id]; return [x.note, x.qty !== null && `Menge im Angebot: ${fmtQty(x.qty)}`].filter(Boolean).join(' · '); };
  return (
    <div className="stack">
      {winner && <div className="callout good"><b>Zugesagt an {winner.name}.</b> {winner.is_house ? 'Ihre Zusage ist dort angekommen.' : <>Der Händler sieht die Zusage, wenn er seinen Link öffnet. Sagen Sie kurz Bescheid: {winner.email && <a href={`mailto:${encodeURIComponent(winner.email)}?subject=${encodeURIComponent(`Zusage: ${q.name}`)}&body=${encodeURIComponent(`Guten Tag${winner.contact ? ` ${winner.contact}` : ''},\n\nich nehme Ihr Angebot für „${q.name}“ an.\n\nFreundliche Grüße`)}`}>Mail schreiben</a>}{winner.email && winner.phone && ' oder '}{winner.phone && <a href={`tel:${winner.phone}`}>{winner.phone}</a>}</>} <button className="linkbtn" onClick={copy}>Nochmal anfragen</button></div>}
      <div className="pcards">
        {order.map((t) => {
          const b = by[t.id];
          const diff = best && t.complete && t.id !== best.id ? t.sum - best.sum : null;
          return (
            <section key={t.id} className={`card pcard ${t.id === c.best && bids.length > 1 ? 'best' : ''} ${t.id === q.awarded_bid_id ? 'won' : ''}`}>
              <div className="row between"><h2>{b.name}{b.is_public && <small className="muted"> Auftragsbörse</small>}</h2>{b.has_pdf && <button className="btn sm ghost" onClick={() => run(() => download(`/portal/bids/${b.id}/pdf`, 'Angebot.pdf'))}><Icon name="download" size={15} /> PDF</button>}</div>
              <div className="offersum">{fmtEUR(t.sum)}</div>
              <div className={`pverdict ${t.id === c.best && bids.length > 1 ? 'good' : !t.complete ? 'bad' : ''}`}>{!t.complete ? `unvollständig: ${pl(t.missing, 'Preis fehlt', 'Preise fehlen')}` : t.id === c.best && bids.length > 1 ? 'günstigstes vollständiges Angebot' : diff !== null ? `${fmtEUR(diff)} teurer (${fmtNum((diff / best.sum) * 100, 0)} %)` : 'vollständig'}</div>
              <dl>
                <dt>Fracht</dt><dd>{b.freight === null ? (b.is_house ? 'laut Angebot' : 'keine Angabe') : b.freight === 0 ? 'frei' : fmtEUR(b.freight)}</dd>
                {b.extra_net > 0 && <><dt>Zusätzliche Positionen</dt><dd>{fmtEUR(b.extra_net)}</dd></>}
                <dt>Lieferzeit</dt><dd>{b.delivery_time || (b.is_house ? 'laut Angebot' : 'keine Angabe')}</dd>
                <dt>Gültig bis</dt><dd className={b.valid_until && b.valid_until < today ? 'late' : ''}>{b.valid_until ? fmtDate(b.valid_until) : 'keine Angabe'}</dd>
              </dl>
              {b.note && <p className="small notetext">„{b.note}“</p>}
              {!closed && <button className={`btn ${t.id === c.best || bids.length === 1 ? 'primary' : ''}`} onClick={() => award(t)}>Zusagen</button>}
            </section>
          );
        })}
      </div>
      {incomplete && <div className="callout warn">Nicht alle Händler haben alles angeboten. Fair vergleichbar sind {pl(c.commonCount, 'Position', 'Positionen')}, die bei allen einen Preis haben: {order.map((t) => `${t.name} ${fmtEUR(t.common)}`).join(' · ')}.</div>}
      {c.mix && c.mix.dealers.length > 1 && c.mix.saving > 0 && <div className="callout amber row between"><span><b>Aufgeteilt {fmtEUR(c.mix.saving)} günstiger:</b> jede Position beim günstigsten Händler, zusammen {fmtEUR(c.mix.sum)} inklusive Fracht. {c.mix.dealers.map((id) => `${by[id].name} ${pl(Object.values(c.mix.pick).filter((x) => x === id).length, 'Position', 'Positionen')}`).join(', ')}.</span><span className="muted small">Fragen Sie vorher, ob die Preise auch für Teilmengen gelten.</span></div>}
      {c.noQty > 0 && <div className="muted small">{pl(c.noQty, 'Position ohne Menge ist', 'Positionen ohne Menge sind')} nicht in den Summen enthalten.</div>}
      <div className="row between">
        <div className="row scrollx"><button className={`pill ${filter === 'alle' ? 'on' : ''}`} onClick={() => setFilter('alle')}>Alle Positionen</button>{wide.length > 0 && <button className={`pill ${filter === 'spanne' ? 'on' : ''}`} onClick={() => setFilter('spanne')}>Große Unterschiede {wide.length}</button>}{gaps.length > 0 && <button className={`pill ${filter === 'fehlt' ? 'on' : ''}`} onClick={() => setFilter('fehlt')}>Preis fehlt {gaps.length}</button>}</div>
        <button className="btn" onClick={() => run(() => download(`/portal/requests/${q.id}/export`, 'Vergleich.xlsx'), 'Excel-Datei gespeichert')}><Icon name="download" size={16} /> Excel</button>
      </div>
      {isMobile ? rows.map((r) => (
        <div key={r.position.id} className="card pcmp">
          <div className="muted small">{r.position.oz} · {r.position.qty === null ? 'Menge offen' : `${fmtQty(r.position.qty)} ${r.position.unit || ''}`}{!r.counts && ' · nicht in der Summe'}</div>
          <b>{r.position.short_text}</b>
          {[...cols].sort((a, b) => (r.cells[a.id].price ?? Infinity) - (r.cells[b.id].price ?? Infinity)).map((b) => <div key={b.id} className={`pline ${bids.length > 1 && r.min !== null && r.cells[b.id].price === r.min ? 'min' : ''}`}><span className="grow">{b.name}{extraNote(r, b) && <small>{extraNote(r, b)}</small>}</span><span className="pprice">{cell(r, b)}</span></div>)}
        </div>
      )) : (
        <div className="tablewrap ptable">
          <table className="t"><thead><tr><th>Pos.</th><th>Bezeichnung</th><th className="num">Menge</th>{cols.map((b) => <th key={b.id} className="num">{b.name}<small>EP / GP netto</small></th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.position.id}><td className="muted small">{r.position.oz}</td><td><b>{r.position.short_text}</b>{!r.counts && <div className="muted small">nicht in der Summe</div>}{r.spread >= 20 && <div className="muted small">{r.spread} % Unterschied</div>}</td><td className="num">{r.position.qty === null ? '–' : `${fmtQty(r.position.qty)} ${r.position.unit || ''}`}</td>
                {cols.map((b) => <td key={b.id} className={`num pprice ${bids.length > 1 && r.min !== null && r.cells[b.id].price === r.min ? 'min' : ''}`}>{cell(r, b)}{extraNote(r, b) && <div className="pnote">{extraNote(r, b)}</div>}</td>)}</tr>
            ))}</tbody></table>
        </div>
      )}
    </div>
  );
}
