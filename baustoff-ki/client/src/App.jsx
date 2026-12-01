import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, onAuthRequired, onSaveState } from './api.js';
import { Seg, useLoad, useIsMobile } from './components/ui.jsx';
import Icon from './components/Icon.jsx';
import More from './pages/More.jsx';
import Auth from './pages/Auth.jsx';
import { MODES } from '../../shared/groups.js';
import Dashboard from './pages/Dashboard.jsx';
import Customers from './pages/Customers.jsx';
import Customer from './pages/Customer.jsx';
import Projects from './pages/Projects.jsx';
import Project from './pages/Project.jsx';
import Suppliers from './pages/Suppliers.jsx';
import Requests from './pages/Requests.jsx';
import Calculators from './pages/Calculators.jsx';
import PlanPage from './pages/PlanPage.jsx';
import Knowledge from './pages/Knowledge.jsx';
import Prices from './pages/Prices.jsx';
import FollowUps from './pages/FollowUps.jsx';
import Search from './pages/Search.jsx';
import Settings from './pages/Settings.jsx';

const AppCtx = createContext({});
export const useApp = () => useContext(AppCtx);
const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
export const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';

function SaveIndicator() {
  const [s, setS] = useState({ status: 'idle' });
  useEffect(() => onSaveState(setS), []);
  if (s.status === 'idle') return null;
  const txt = { saving: 'speichert …', saved: `gespeichert ${s.at ? s.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''}`, error: 'nicht gespeichert' }[s.status];
  return <div className={`savestate ${s.status}`}>{s.status === 'saved' && <Icon name="check" size={14} />}{txt}</div>;
}

/** Anmelde-Schranke: ohne Konto/Sitzung erscheint zuerst Login bzw. Registrierung. */
export default function App() {
  const [auth, setAuth] = useState(null);
  const check = useCallback(() => api.get('/auth/status').then(setAuth).catch(() => setAuth({ user: null, firstUser: false })), []);
  useEffect(() => { check(); }, [check]);
  useEffect(() => onAuthRequired(() => setAuth((a) => ({ ...(a || {}), user: null }))), []);
  if (!auth) return <div className="splash"><span className="brand-mark"><Icon name="layers" size={22} /></span></div>;
  if (!auth.user) return <Auth status={auth} onDone={(user) => setAuth({ ...auth, user, firstUser: false })} />;
  return <Shell user={auth.user} onLogout={async () => { await api.post('/auth/logout').catch(() => {}); setAuth({ ...auth, user: null }); }} />;
}

function Shell({ user, onLogout }) {
  const [mode, setModeState] = useState(ls.get('mode', 'galabau'));
  const [theme, setTheme] = useState(ls.get('theme', 'light'));
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const nav = useNavigate();
  const dash = useLoad('/dashboard');
  const settings = useLoad('/settings');
  const isMobile = useIsMobile();
  const showHochbau = Boolean(settings.data?.show_hochbau);
  useEffect(() => { document.documentElement.dataset.theme = theme; ls.set('theme', theme); }, [theme]);
  useEffect(() => { if (settings.data && !showHochbau && mode !== 'galabau') { setModeState('galabau'); ls.set('mode', 'galabau'); } }, [settings.data, showHochbau, mode]);
  const setMode = (m) => { setModeState(m); ls.set('mode', m); };
  const counts = dash.data ? { req: dash.data.openRequests.filter((r) => ['angefragt', 'ausstehend', 'rueckfrage'].includes(r.status)).length, fu: dash.data.followups.today.length + dash.data.followups.overdue.length } : {};
  const ctx = { mode, setMode, user, isAdmin: user.role === 'admin', showHochbau, reloadSettings: settings.reload, refreshCounts: dash.reload, theme, setTheme, isMobile, counts, onLogout };
  const link = (to, icon, label, cnt) => <NavLink to={to} end={to === '/'}><Icon name={icon} /><span>{label}</span>{cnt ? <b className="cnt">{cnt}</b> : null}</NavLink>;
  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <nav className="side">
          <div className="brand brand-light"><span className="brand-mark"><Icon name="layers" size={18} /></span><b>Baustoff-KI</b></div>
          <button className="btn primary side-cta" onClick={() => nav('/kunden?neu=1')}><Icon name="plus" /><span>Neues LV</span></button>
          <div className="sec">Arbeit</div>
          {link('/', 'home', 'Übersicht')}
          {link('/kunden', 'users', 'Kunden')}
          {link('/projekte', 'folder', 'Projekte & LVs')}
          {link('/anfragen', 'mail', 'Lieferantenanfragen', counts.req)}
          {link('/wiedervorlagen', 'clock', 'Nachfassen', counts.fu)}
          <div className="sec">Werkzeuge</div>
          {link('/plan', 'ruler', 'Plan analysieren')}
          {link('/rechner', 'calc', 'Material-Rechner')}
          <div className="sec">Stammdaten</div>
          {link('/lieferanten', 'truck', 'Lieferanten')}
          {link('/wissen', 'book', 'Produkte & Wissen')}
          {link('/preise', 'chart', 'Preishistorie')}
          {link('/einstellungen', 'settings', 'Einstellungen')}
          <div className="side-user">
            <span className="avatar">{initials(user.name)}</span>
            <span className="grow"><b>{user.name}</b><small>{user.role_label}</small></span>
            <button className="iconbtn" title="Abmelden" onClick={onLogout}><Icon name="logout" /></button>
          </div>
        </nav>
        <div className="main">
          <header className="top">
            <form className="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/suche?q=${encodeURIComponent(q.trim())}`); }}>
              <Icon name="search" className="search-ico" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={isMobile ? 'Suchen …' : 'Suchen: Kunde, Projekt, Produkt – z. B. „alle LVs von Kunde Müller“'} />
            </form>
            <SaveIndicator />
            {showHochbau && !isMobile && <Seg options={Object.entries(MODES).map(([k, v]) => ({ value: k, label: v.short }))} value={mode} onChange={setMode} />}
            {!isMobile && <button className="iconbtn" title="Hell/Dunkel" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>}
            <div className="usermenu">
              <button className="avatar-btn" onClick={() => setMenu(!menu)} title={user.name}><span className="avatar">{initials(user.name)}</span>{!isMobile && <span className="um-name">{user.name.split(' ')[0]}</span>}</button>
              {menu && (
                <div className="um-pop" onMouseLeave={() => setMenu(false)}>
                  <div className="um-head"><b>{user.name}</b><small>{user.email} · {user.role_label}</small></div>
                  <button onClick={() => { setMenu(false); nav('/einstellungen'); }}><Icon name="settings" /> Einstellungen</button>
                  <button onClick={() => { setMenu(false); setTheme(theme === 'dark' ? 'light' : 'dark'); }}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /> {theme === 'dark' ? 'Helles Design' : 'Dunkles Design'}</button>
                  <button onClick={onLogout}><Icon name="logout" /> Abmelden</button>
                </div>
              )}
            </div>
          </header>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/kunden" element={<Customers />} />
            <Route path="/kunden/:id" element={<Customer />} />
            <Route path="/projekte" element={<Projects />} />
            <Route path="/projekte/:id" element={<Project />} />
            <Route path="/anfragen" element={<Requests />} />
            <Route path="/wiedervorlagen" element={<FollowUps />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/plan/:id" element={<PlanPage />} />
            <Route path="/rechner" element={<Calculators />} />
            <Route path="/lieferanten" element={<Suppliers />} />
            <Route path="/wissen" element={<Knowledge />} />
            <Route path="/preise" element={<Prices />} />
            <Route path="/suche" element={<Search />} />
            <Route path="/einstellungen" element={<Settings />} />
            <Route path="/mehr" element={<More />} />
            <Route path="*" element={<div className="page"><h1>Seite nicht gefunden</h1></div>} />
          </Routes>
        </div>
        {isMobile && (
          <nav className="bottomnav">
            <NavLink to="/" end><Icon name="home" size={22} />Start</NavLink>
            <NavLink to="/kunden"><Icon name="users" size={22} />Kunden</NavLink>
            <NavLink to="/projekte"><Icon name="folder" size={22} />LVs</NavLink>
            <NavLink to="/wiedervorlagen"><Icon name="clock" size={22} />Nachfassen{counts.fu ? <b className="cnt">{counts.fu}</b> : null}</NavLink>
            <NavLink to="/mehr"><Icon name="menu" size={22} />Mehr</NavLink>
          </nav>
        )}
      </div>
    </AppCtx.Provider>
  );
}
