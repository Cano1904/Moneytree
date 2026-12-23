import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { TEST } from './testversion.js';
import { api, onAuthRequired, onSaveState } from './api.js';
import { Seg, useLoad, useIsMobile } from './components/ui.jsx';
import Icon from './components/Icon.jsx';
import NewLv from './components/NewLv.jsx';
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
import FieldNotes from './pages/FieldNotes.jsx';
import FieldNoteForm from './components/FieldNoteForm.jsx';
import Tenders, { Tender } from './pages/Tenders.jsx';
import Orders from './pages/Orders.jsx';
import Delivery from './pages/Delivery.jsx';
import Stats from './pages/Stats.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Notifications, { Bell } from './components/Bell.jsx';
import { setLinkBase } from './links.js';
import { pushOff } from './push.js';

// Kundenbereich und Händlerseite nur bei Bedarf laden
const PortalApp = lazy(() => import('./portal/PortalApp.jsx'));
const DealerBid = lazy(() => import('./portal/DealerBid.jsx'));
const Splash = () => <div className="splash"><img className="brand-mark" src="/icon.svg" alt="" /></div>;

const AppCtx = createContext({});
export const useApp = () => useContext(AppCtx);
const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
export const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';

function SaveIndicator() {
  const [s, setS] = useState({ status: 'idle' });
  useEffect(() => onSaveState(setS), []);
  if (s.status === 'idle') return null;
  const txt = { saving: 'speichert …', saved: `gespeichert ${s.at ? s.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''}`, error: 'nicht gespeichert' }[s.status];
  return <div className={`savestate ${s.status}`}>{s.status === 'saved' && <Icon name="check" size={16} />}<span>{txt}</span></div>;
}

/** Anmelde-Schranke: ohne Konto/Sitzung erscheint zuerst Login bzw. Registrierung. */
export default function App() {
  const [auth, setAuth] = useState(null);
  const { pathname } = useLocation();
  const nav = useNavigate();
  const check = useCallback(() => api.get('/auth/status').then((a) => { setLinkBase(a.base); setAuth(a); }).catch(() => setAuth({ user: null, firstUser: false })), []);
  useEffect(() => { check(); }, [check]);
  useEffect(() => onAuthRequired(() => setAuth((a) => ({ ...(a || {}), user: null }))), []);
  if (/^\/angebot\/[^/]+$/.test(pathname)) return <Suspense fallback={<Splash />}><Routes><Route path="/angebot/:token" element={<DealerBid />} /></Routes></Suspense>;
  if (!auth) return <Splash />;
  if (/^\/passwort\/[^/]+$/.test(pathname)) return <Routes><Route path="/passwort/:token" element={<ResetPassword onDone={() => { nav('/', { replace: true }); check(); }} />} /></Routes>;
  if (!auth.user && auth.portal && pathname.startsWith('/boerse')) return <Guest />;
  if (!auth.user) return <Auth status={auth} onDone={() => { if (/^\/(einladung|registrieren)/.test(pathname)) nav('/', { replace: true }); check(); }} />;
  const logout = async () => { await pushOff().catch(() => {}); await api.post('/auth/logout').catch(() => {}); nav('/'); setAuth({ ...auth, user: null }); };
  if (auth.user.role === 'kunde') return <Suspense fallback={<Splash />}><PortalApp user={auth.user} company={auth.company} onLogout={logout} onUser={(user) => setAuth({ ...auth, user })} /></Suspense>;
  return <Shell user={auth.user} onLogout={logout} />;
}

/** Auftragsbörse ohne Anmeldung. */
function Guest() {
  return (
    <div className="portal">
      <header className="ptop"><Link to="/boerse" className="brand"><img className="brand-mark" src="/icon.svg" alt="" />Emca</Link><span className="grow" /><Link to="/" className="btn">Anmelden</Link></header>
      <main className="pmain"><Routes><Route path="/boerse" element={<Tenders />} /><Route path="/boerse/:code" element={<Tender />} /></Routes></main>
    </div>
  );
}

// Navigation: wenige Hauptpunkte, Verwandtes als Reiter darunter
export const NAV = [
  { to: '/', icon: 'home', label: 'Übersicht' },
  { to: '/uebergaben', icon: 'inbox', label: 'Übergaben', count: 'field' },
  { to: '/kunden', icon: 'users', label: 'Kunden' },
  { to: '/projekte', icon: 'folder', label: 'LVs', count: 'fu', sub: [['/projekte', 'Alle LVs'], ['/wiedervorlagen', 'Nachfassen', 'fu']] },
  { to: '/auftraege', icon: 'truck', label: 'Aufträge', count: 'orders', also: ['/lieferung'] },
  { to: '/anfragen', icon: 'box', label: 'Lieferanten', count: 'req', ek: true, sub: [['/anfragen', 'Offene Anfragen', 'req'], ['/lieferanten', 'Lieferantenliste'], ['/preise', 'Einkaufspreise']] },
  { to: '/rechner', icon: 'calc', label: 'Material & Pläne', sub: [['/rechner', 'Material-Rechner'], ['/plan', 'Plan ausmessen'], ['/wissen', 'Produkte & Wissen']] },
  { to: '/boerse', icon: 'layers', label: 'Auftragsbörse' },
  { to: '/auswertung', icon: 'chart', label: 'Auswertung' },
  { to: '/einstellungen', icon: 'settings', label: 'Einstellungen' },
];
const inSection = (n, path) => (n.to === '/' ? path === '/' : [n.to, ...(n.also || []), ...(n.sub || []).map((s) => s[0])].some((p) => path === p || path.startsWith(`${p}/`)));

function SubNav({ counts }) {
  const { pathname } = useLocation();
  const n = NAV.find((x) => x.sub?.some(([p]) => p === pathname));
  if (!n) return null;
  return <div className="subnav">{n.sub.map(([to, label, c]) => <NavLink key={to} to={to} end>{label}{c && counts[c] ? <b className="cnt">{counts[c]}</b> : null}</NavLink>)}</div>;
}

function Shell({ user, onLogout }) {
  const [mode, setModeState] = useState(ls.get('mode', 'galabau'));
  const [theme, setTheme] = useState(ls.get('theme', 'light'));
  const [q, setQ] = useState('');
  const [newLv, setNewLv] = useState(null);
  const [fieldNote, setFieldNote] = useState(null);
  const [fieldTick, setFieldTick] = useState(0);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const dash = useLoad('/dashboard');
  const settings = useLoad('/settings');
  const isMobile = useIsMobile();
  const showHochbau = Boolean(settings.data?.show_hochbau);
  useEffect(() => { document.documentElement.dataset.theme = theme; ls.set('theme', theme); }, [theme]);
  useEffect(() => { if (settings.data && !showHochbau && mode !== 'galabau') { setModeState('galabau'); ls.set('mode', 'galabau'); } }, [settings.data, showHochbau, mode]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const setMode = (m) => { setModeState(m); ls.set('mode', m); };
  const counts = dash.data ? { req: (dash.data.openRequests || []).filter((r) => r.waiting).length, fu: dash.data.followups.today.length + dash.data.followups.overdue.length, field: (user.role === 'aussendienst' ? 0 : dash.data.field.open) + dash.data.field.replies, orders: !user.see_ek ? 0 : dash.data.orders.projects.filter((p) => ['bestellen', 'mangel'].includes(p.progress.step)).length } : {};
  // Neues vom Außendienst oder Büro ohne Neuladen anzeigen: beim Zurückkehren in die App und alle zwei Minuten
  const { reload: reloadDash } = dash;
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') { reloadDash(); setFieldTick((n) => n + 1); } };
    const t = setInterval(look, 120e3);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, [reloadDash]);
  const outside = user.role === 'aussendienst';
  const openFieldNote = useCallback((opts = {}) => setFieldNote(opts), []);
  /** „Neues LV“ von überall öffnen, optional direkt für einen Kunden oder mit abgelegter Datei. */
  const openNewLv = useCallback((opts = {}) => setNewLv(opts), []);
  const ctx = { mode, setMode, user, isAdmin: user.role === 'admin', canEk: user.see_ek, showHochbau, reloadSettings: settings.reload, refreshCounts: dash.reload, theme, setTheme, isMobile, counts, onLogout, openNewLv, openFieldNote, fieldTick };
  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <nav className="side" aria-label="Hauptmenü">
          <Link to="/" className="brand brand-light"><img className="brand-mark" src="/icon.svg" alt="" /><b>Emca</b></Link>
          {outside ? <button className="btn primary side-cta" onClick={() => openFieldNote()} title="Ans Büro"><Icon name="send" /><span>Ans Büro</span></button> : <button className="btn primary side-cta" onClick={() => openNewLv()} title="Neues LV"><Icon name="plus" /><span>Neues LV</span></button>}
          {NAV.filter((n) => user.see_ek || !n.ek).map((n) => <Link key={n.to} to={n.to} title={n.label} className={inSection(n, pathname) ? 'active' : ''}><Icon name={n.icon} /><span>{n.label}</span>{counts[n.count] ? <b className="cnt">{counts[n.count]}</b> : null}</Link>)}
          <div className="side-user">
            <span className="avatar">{initials(user.name)}</span>
            <span className="grow"><b>{user.name}</b><small>{user.role_label}</small></span>
            {!TEST && <button className="iconbtn" title="Abmelden" onClick={onLogout}><Icon name="logout" /></button>}
          </div>
        </nav>
        <div className="main">
          <header className="top">
            <form className="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/suche?q=${encodeURIComponent(q.trim())}`); }}>
              <Icon name="search" className="search-ico" />
              <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Suchen" placeholder={isMobile ? 'Suchen …' : 'Kunde, Bauvorhaben oder Produkt suchen'} />
            </form>
            <span className="grow" />
            <SaveIndicator />
            {showHochbau && !isMobile && <Seg options={Object.entries(MODES).map(([k, v]) => ({ value: k, label: v.short }))} value={mode} onChange={setMode} />}
            <Bell />
            <button className="iconbtn hide-mobile" title={theme === 'dark' ? 'Helles Design' : 'Dunkles Design'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
          </header>
          <SubNav counts={counts} />
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/uebergaben" element={<FieldNotes />} />
            <Route path="/boerse" element={<Tenders role={user.role === 'admin' ? 'team-admin' : 'team'} />} />
            <Route path="/boerse/:code" element={<Tender role="team" user={user} />} />
            <Route path="/kunden" element={<Customers />} />
            <Route path="/kunden/:id" element={<Customer />} />
            <Route path="/projekte" element={<Projects />} />
            <Route path="/projekte/:id" element={<ProjectRoute />} />
            <Route path="/auftraege" element={<Orders />} />
            <Route path="/lieferung/:id" element={<Delivery key={pathname} />} />
            <Route path="/auswertung" element={<Stats />} />
            <Route path="/meldungen" element={<Notifications />} />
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
            <Route path="*" element={<div className="page"><h1>Seite nicht gefunden</h1><Link to="/">Zur Übersicht</Link></div>} />
          </Routes>
        </div>
        {isMobile && (
          <nav className="bottomnav" aria-label="Hauptmenü">
            <NavLink to="/" end><Icon name="home" size={22} />Start</NavLink>
            <NavLink to="/kunden"><Icon name="users" size={22} />Kunden</NavLink>
            {outside ? <button className="bn-plus" onClick={() => openFieldNote()} aria-label="Ans Büro"><span><Icon name="send" size={22} /></span>Ans Büro</button>
              : <button className="bn-plus" onClick={() => openNewLv()} aria-label="Neues LV"><span><Icon name="plus" size={24} /></span>Neues LV</button>}
            <NavLink to="/uebergaben"><Icon name="inbox" size={22} />Übergaben{counts.field ? <b className="cnt">{counts.field}</b> : null}</NavLink>
            <NavLink to="/mehr"><Icon name="menu" size={22} />Mehr{(user.see_ek ? counts.req || 0 : 0) + (counts.orders || 0) ? <b className="cnt">{(user.see_ek ? counts.req || 0 : 0) + (counts.orders || 0)}</b> : null}</NavLink>
          </nav>
        )}
        {fieldNote && <FieldNoteForm project={fieldNote.project} onClose={() => setFieldNote(null)} onDone={() => { setFieldTick((n) => n + 1); dash.reload(); }} />}
        {newLv && <NewLv customer={newLv.customer} file={newLv.file} onClose={() => setNewLv(null)} />}
      </div>
    </AppCtx.Provider>
  );
}

/** Eigener Zustand je Projekt – Wechsel zwischen Projekten startet immer sauber. */
function ProjectRoute() {
  const { id } = useParams();
  return <Project key={id} />;
}
