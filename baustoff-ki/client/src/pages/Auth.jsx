// Login & Registrierung – erste Seite vor dem Arbeitsbereich
import { useState } from 'react';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';

export default function Auth({ status, onDone }) {
  const [tab, setTab] = useState(status.firstUser ? 'register' : 'login');
  const [f, setF] = useState({ name: '', email: '', password: '', password2: '', role: 'innendienst', code: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (tab === 'register' && f.password !== f.password2) return setErr('Die Passwörter stimmen nicht überein');
    setBusy(true);
    try {
      const r = tab === 'login' ? await api.post('/auth/login', { email: f.email, password: f.password }) : await api.post('/auth/register', f);
      onDone(r.user);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <div className="auth-visual" style={{ backgroundImage: 'url(/img/login-hero.jpg)' }}>
        <div className="auth-visual-inner">
          <div className="brand brand-light"><span className="brand-mark"><Icon name="layers" size={20} /></span>Baustoff-KI</div>
          <div>
            <h1>Vom Leistungsverzeichnis zum fertigen Angebot – in Minuten statt Tagen.</h1>
            <ul className="auth-points">
              <li><Icon name="file" /> LVs hochladen, KI liest Positionen &amp; Mengen</li>
              <li><Icon name="bolt" /> Preise in der Schnellerfassung eintragen</li>
              <li><Icon name="users" /> Alles nach Kunden sortiert – Innen- &amp; Außendienst gemeinsam</li>
            </ul>
          </div>
          <div className="small" style={{ opacity: 0.75 }}>Garten- und Landschaftsbau · Tiefbau · Baustoffhandel</div>
        </div>
      </div>
      <div className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <div className="brand"><span className="brand-mark"><Icon name="layers" size={20} /></span>Baustoff-KI</div>
          <h2>{tab === 'login' ? 'Willkommen zurück' : status.firstUser ? 'Firmenkonto einrichten' : 'Konto erstellen'}</h2>
          <p className="muted">{tab === 'login' ? `Melden Sie sich an, um mit ${status.company || 'Ihrem Team'} zu arbeiten.` : status.firstUser ? 'Sie sind die erste Person – Ihr Konto wird Administrator.' : 'Für die Registrierung benötigen Sie den Firmen-Zugangscode von Ihrem Administrator.'}</p>
          {!status.firstUser && (
            <div className="auth-tabs">
              <button type="button" className={tab === 'login' ? 'on' : ''} onClick={() => { setTab('login'); setErr(''); }}>Anmelden</button>
              <button type="button" className={tab === 'register' ? 'on' : ''} onClick={() => { setTab('register'); setErr(''); }}>Registrieren</button>
            </div>
          )}
          {tab === 'register' && <label className="f"><span>Vor- und Nachname</span><input required autoComplete="name" value={f.name} onChange={set('name')} placeholder="z. B. Max Mustermann" /></label>}
          <label className="f"><span>E-Mail</span><input required type="email" autoComplete="email" value={f.email} onChange={set('email')} placeholder="name@firma.de" autoFocus /></label>
          <label className="f"><span>Passwort</span><input required type="password" autoComplete={tab === 'login' ? 'current-password' : 'new-password'} minLength={tab === 'register' ? 8 : undefined} value={f.password} onChange={set('password')} placeholder={tab === 'register' ? 'mindestens 8 Zeichen' : ''} /></label>
          {tab === 'register' && <>
            <label className="f"><span>Passwort wiederholen</span><input required type="password" autoComplete="new-password" value={f.password2} onChange={set('password2')} /></label>
            {!status.firstUser && <>
              <div className="f"><span>Ich arbeite im</span>
                <div className="role-pick">
                  {[['innendienst', 'Innendienst', 'Kalkulation & Angebote'], ['aussendienst', 'Außendienst', 'Kunden & Baustellen']].map(([v, l, s]) => (
                    <button type="button" key={v} className={f.role === v ? 'on' : ''} onClick={() => setF({ ...f, role: v })}><b>{l}</b><span>{s}</span></button>
                  ))}
                </div>
              </div>
              <label className="f"><span>Firmen-Zugangscode</span><input required value={f.code} onChange={set('code')} placeholder="vom Administrator" style={{ textTransform: 'uppercase', letterSpacing: '0.15em' }} /></label>
            </>}
          </>}
          {err && <div className="auth-error"><Icon name="alert" size={16} /> {err}</div>}
          <button className="btn primary big-cta" disabled={busy}>{busy ? 'Einen Moment …' : tab === 'login' ? 'Anmelden' : 'Konto erstellen'} <Icon name="arrow" /></button>
          {tab === 'login' && <p className="muted small" style={{ textAlign: 'center' }}>Passwort vergessen? Ihr Administrator kann es unter Einstellungen → Team neu setzen.</p>}
        </form>
      </div>
    </div>
  );
}
