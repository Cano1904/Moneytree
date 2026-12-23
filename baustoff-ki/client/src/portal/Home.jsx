// Startseite des Kunden: Was ist neu, was läuft, was ist fertig
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { REQUEST_STATUS } from '../../../shared/compare.js';
import { fmtDate, fmtEUR } from '../../../shared/format.js';

const days = (iso) => Math.round((new Date(`${iso}T00:00`) - new Date(new Date().toDateString())) / 864e5);
export const deadlineText = (iso) => { const d = days(iso); return d < 0 ? 'Frist abgelaufen' : d === 0 ? 'Frist endet heute' : d === 1 ? 'noch 1 Tag' : `noch ${d} Tage`; };
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function Row({ q }) {
  const step = q.status === 'entwurf' ? { text: q.positions ? 'Prüfen und an Händler schicken' : 'Positionen ergänzen', you: true, to: '' }
    : q.status === 'vergeben' ? { text: `Zugesagt an ${q.best?.name || 'Händler'}`, to: '?schritt=vergleich' }
      : q.status === 'beendet' ? { text: 'Ohne Auftrag beendet', to: '?schritt=vergleich' }
        : q.unread ? { text: pl(q.unread, 'neue Nachricht', 'neue Nachrichten'), you: true, to: '?schritt=haendler' }
          : q.submitted ? { text: q.waiting ? `${q.submitted} von ${q.dealers} Angeboten da` : 'Alle Angebote da – jetzt vergleichen', you: q.fresh > 0 || !q.waiting, to: '?schritt=vergleich' }
            : q.public_code && !q.public_blocked && !q.waiting ? { text: 'Öffentlich ausgeschrieben, noch kein Angebot', to: '?schritt=haendler' }
            : { text: q.waiting ? `Wartet auf ${pl(q.waiting, 'Händler', 'Händler')}` : 'Alle Händler haben abgesagt', you: !q.waiting, to: '?schritt=haendler' };
  return (
    <Link to={`/lv/${q.id}${step.to}`} className={`preq ${step.you ? 'you' : ''}`}>
      <span className="grow"><b>{q.name}</b><span className="muted small">{[q.site, pl(q.positions, 'Position', 'Positionen'), q.status === 'angefragt' && q.deadline && deadlineText(q.deadline)].filter(Boolean).join(' · ')}</span></span>
      {q.dealers > 0 && <span className="preq-prog" aria-label={`${q.submitted} von ${q.dealers} Angeboten`}><span className="progress"><i style={{ width: `${(q.submitted / q.dealers) * 100}%` }} /></span></span>}
      <span className="preq-step"><b>{step.text}</b>{q.best && q.status !== 'beendet' && <span className="muted small">{q.status === 'vergeben' ? '' : 'günstigstes: '}{fmtEUR(q.best.sum)} netto</span>}</span>
      {q.fresh > 0 ? <Badge color="green">{q.fresh} neu</Badge> : <Badge color={REQUEST_STATUS[q.status].color}>{REQUEST_STATUS[q.status].label}</Badge>}
      <Icon name="arrow" className="muted hide-mobile" />
    </Link>
  );
}

export default function Home({ user, onFile }) {
  const { data } = useLoad('/portal/overview');
  const [over, setOver] = useState(false);
  const [q, setQ] = useState('');
  const nav = useNavigate();
  if (!data) return <div className="muted">Lade …</div>;
  const hit = data.requests.filter((x) => !q || `${x.name} ${x.site || ''}`.toLowerCase().includes(q.toLowerCase()));
  const running = hit.filter((x) => ['entwurf', 'angefragt'].includes(x.status));
  const done = hit.filter((x) => !['entwurf', 'angefragt'].includes(x.status));
  return (
    <>
      <div className={`phero ${over ? 'over' : ''}`} style={{ backgroundImage: 'url(/img/paving.jpg)' }} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) { onFile(f); nav('/neu'); } }}>
        <div>
          <h1>{over ? 'Datei loslassen' : data.requests.length ? `Hallo ${user.name.split(' ')[0]}` : 'Ein LV, alle Händlerpreise nebeneinander'}</h1>
          <p>{data.requests.length ? 'Neues Material nötig? LV hochladen und Preise vergleichen.' : 'LV hochladen, an Händler schicken und das beste Angebot auswählen.'}</p>
        </div>
        <div className="row"><Link className="btn big-hero" to="/neu?art=auftrag">Auftrag ausschreiben</Link><Link className="btn primary big-hero" to="/neu"><Icon name="upload" /> LV hochladen</Link></div>
      </div>
      {!data.requests.length ? (
        <ol className="psteps">
          <li><b>LV hochladen</b><span>PDF, Excel, GAEB, Foto oder einfach eine Liste eintippen. Emca liest Positionen und Mengen aus.</span></li>
          <li><b>An Händler schicken</b><span>{data.house} bekommt es direkt. Alle anderen über einen Link, ohne eigenes Konto.</span></li>
          <li><b>Vergleichen und zusagen</b><span>Preis für Preis nebeneinander, fehlende Positionen fallen sofort auf.</span></li>
        </ol>
      ) : (
        <>
          {data.requests.length > 8 && <input type="search" className="psearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="LV oder Baustelle suchen" />}
          <h2 className="psec">Laufend</h2>
          <div className="card plist">{running.length ? running.map((x) => <Row key={x.id} q={x} />) : <div className="empty">Nichts offen.</div>}</div>
          {done.length > 0 && <><h2 className="psec">Abgeschlossen</h2><div className="card plist">{done.map((x) => <Row key={x.id} q={x} />)}</div></>}
        </>
      )}
      {data.requests.length > 0 && <p className="muted small" style={{ marginTop: 18 }}>Stand {fmtDate(new Date())}. Preise netto, wie vom Händler angegeben.</p>}
    </>
  );
}
