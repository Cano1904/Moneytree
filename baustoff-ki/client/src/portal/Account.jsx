import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Field, Modal, useAction } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { TEST } from '../testversion.js';
import { PushToggle } from '../components/Bell.jsx';

export default function Account({ user, company, onLogout, onUser }) {
  const [f, setF] = useState({ name: user.name, company: user.company || '', phone: user.phone || '' });
  const [pw, setPw] = useState({ current: '', password: '' });
  const [del, setDel] = useState(null);
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const dirty = f.name !== user.name || f.company !== (user.company || '') || f.phone !== (user.phone || '');
  return (
    <div className="pnarrow stack">
      <h1>Konto</h1>
      <Link to="/haendler" className="card row show-mobile" style={{ color: 'var(--text)' }}><Icon name="truck" /><b className="grow">Meine Händler</b><Icon name="arrow" size={16} /></Link>
      <div className="card stack">
        <Field label="Name"><input value={f.name} onChange={set('name')} autoComplete="name" /></Field>
        <Field label="Firma"><input value={f.company} onChange={set('company')} autoComplete="organization" /></Field>
        <Field label="Telefon"><input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field>
        <div className="muted small">Händler sehen bei einer Anfrage Name, Firma, Telefon und Ihre E-Mail {user.email}.</div>
        <button className="btn primary" disabled={!dirty || busy || !f.name.trim()} onClick={async () => { const r = await run(() => api.patch('/portal/me', f), 'Gespeichert'); if (r) onUser({ ...user, ...f }); }}>Speichern</button>
      </div>
      <PushToggle />
      {!TEST && <>
        <div className="card stack">
          <h2>Passwort ändern</h2>
          <Field label="Aktuelles Passwort"><input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="Neues Passwort (mind. 8 Zeichen)"><input type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
          <button className="btn" disabled={busy || !pw.current || pw.password.length < 8} onClick={async () => { if (await run(() => api.post('/auth/password', pw), 'Passwort geändert')) setPw({ current: '', password: '' }); }}>Passwort ändern</button>
        </div>
        <div className="row between"><button className="btn" onClick={onLogout}><Icon name="logout" /> Abmelden</button><button className="btn ghost danger" onClick={() => setDel('')}>Konto löschen</button></div>
      </>}
      <p className="muted small">Emca wird von {company} betrieben. Ihre Anfrage geht nur an die Händler, die Sie auswählen, und Händler sehen in Emca keine Preise anderer Händler. Die Administratoren des Betreibers verwalten die Datenbank, in der Ihre Daten liegen.</p>
      {del !== null && (
        <Modal title="Konto löschen" onClose={() => setDel(null)} footer={<><button className="btn" onClick={() => setDel(null)}>Abbrechen</button><button className="btn danger-solid" disabled={busy || !del} onClick={async () => { if (await run(() => api.request('DELETE', '/portal/me', { password: del }), 'Konto gelöscht')) onLogout(); }}>Endgültig löschen</button></>}>
          <div className="stack"><p>Ihre LVs, Händleradressen und Angebote werden gelöscht, verschickte Links funktionieren nicht mehr. Anfragen, die {company} schon bekommen hat, bleiben dort als Vorgang gespeichert.</p>
            <Field label="Zur Bestätigung Ihr Passwort"><input type="password" autoComplete="current-password" value={del} onChange={(e) => setDel(e.target.value)} /></Field></div>
        </Modal>
      )}
    </div>
  );
}
