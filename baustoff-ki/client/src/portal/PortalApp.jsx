// Kundenbereich: eigene Oberfläche mit nur drei Punkten – Meine LVs, Händler, Konto
import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Tenders, { Tender } from '../pages/Tenders.jsx';
import Home from './Home.jsx';
import NewRequest from './NewRequest.jsx';
import Request from './Request.jsx';
import Dealers from './Dealers.jsx';
import Account from './Account.jsx';
import Notifications, { Bell } from '../components/Bell.jsx';

const LINKS = [['/', 'folder', 'Meine LVs'], ['/boerse', 'layers', 'Auftragsbörse'], ['/haendler', 'truck', 'Händler'], ['/konto', 'user', 'Konto']];
const RequestRoute = () => { const { id } = useParams(); return <Request key={id} id={id} />; };

export default function PortalApp({ user, company, onLogout, onUser }) {
  const { pathname } = useLocation();
  const [file, setFile] = useState(null); // auf der Startseite abgelegte Datei
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const active = (to) => (to === '/' ? pathname === '/' || pathname.startsWith('/lv') || pathname === '/neu' : pathname.startsWith(to));
  return (
    <div className="portal">
      <header className="ptop">
        <Link to="/" className="brand"><img className="brand-mark" src="/icon.svg" alt="" />Emca</Link>
        <nav className="hide-mobile" aria-label="Hauptmenü">{LINKS.map(([to, , l]) => <Link key={to} to={to} className={active(to) ? 'active' : ''}>{l}</Link>)}</nav>
        <span className="grow" />
        <Link to="/neu" className="btn primary hide-mobile"><Icon name="plus" /> Neues LV</Link>
        <Bell />
        <span className="muted small show-mobile">{user.company || user.name}</span>
      </header>
      <main className="pmain">
        <Routes>
          <Route path="/" element={<Home user={user} onFile={setFile} />} />
          <Route path="/neu" element={<NewRequest file={file} clearFile={() => setFile(null)} />} />
          <Route path="/lv/:id" element={<RequestRoute />} />
          <Route path="/boerse" element={<Tenders role="kunde" />} />
          <Route path="/boerse/:code" element={<Tender role="kunde" user={user} />} />
          <Route path="/haendler" element={<Dealers />} />
          <Route path="/konto" element={<Account user={user} company={company} onLogout={onLogout} onUser={onUser} />} />
          <Route path="/meldungen" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="bottomnav" aria-label="Hauptmenü">
        <NavLink to="/" className={active('/') && pathname !== '/neu' ? 'active' : ''} end><Icon name="folder" size={22} />Meine LVs</NavLink>
        <Link to="/neu" className="bn-plus"><span><Icon name="plus" size={24} /></span>Neues LV</Link>
        <NavLink to="/boerse"><Icon name="layers" size={22} />Börse</NavLink>
        <NavLink to="/konto"><Icon name="user" size={22} />Konto</NavLink>
      </nav>
    </div>
  );
}
