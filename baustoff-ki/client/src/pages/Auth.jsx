// Login & Registrierung – eine Anmeldung für Kunden und Mitarbeiter, bei der Registrierung wählt man die Seite
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';

export default function Auth({ status, onDone }) {
  const { pathname } = useLocation();
  const invite = pathname.match(/^\/einladung\/([\w-]+)/)?.[1];
  const wantsNew = Boolean(invite) || pathname.startsWith('/registrieren');
  const [tab, setTab] = useState(status.firstUser || wantsNew ? 'register' : 'login');
  const [side, setSide] = useState(status.firstUser || !status.portal ? 'team' : wantsNew ? 'kunde' : null);
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '', password: '', password2: '', role: 'innendienst', code: '' });
  const [invited, setInvited] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const company = status.company || 'Ihrem Händler';
  useEffect(() => { if (invite) api.get(`/auth/invite/${invite}`).then((c) => { setInvited(c); setF((x) => ({ ...x, company: c.name, name: c.contact || '', email: c.email || '', phone: c.phone || '' })); }).catch((e) => setErr(e.message)); }, [invite]);
  const [sent, setSent] = useState(null);
  const forgot = async () => { setErr(''); if (!/^\S+@\S+\.\S+$/.test(f.email)) { setErr('Bitte zuerst oben Ihre E-Mail eintragen'); return; } setBusy(true); try { await api.post('/auth/forgot', { email: f.email }); setSent(f.email); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (tab === 'register' && f.password !== f.password2) return setErr('Die Passwörter stimmen nicht überein');
    setBusy(true);
    try {
      const r = tab === 'login' ? await api.post('/auth/login', { email: f.email, password: f.password })
        : side === 'kunde' ? await api.post('/auth/register-customer', { ...f, invite: invited ? invite : undefined }) : await api.post('/auth/register', f);
      onDone(r.user);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
    return null;
  };
  const register = tab === 'register';
  const kunde = register && side === 'kunde';
  const choose = register && !side;
  const points = kunde || (!register && status.portal)
    ? [['file', 'LV hochladen, Positionen und Mengen werden ausgelesen'], ['send', 'Mit einem Klick bei mehreren Händlern anfragen'], ['euro', 'Preise nebeneinander vergleichen und zusagen']]
    : [['file', 'LVs hochladen, KI liest Positionen und Mengen'], ['bolt', 'Preise in der Schnellerfassung eintragen'], ['users', 'Alles nach Kunden sortiert, Innen- und Außendienst gemeinsam']];
  return (
    <div className="auth">
      <div className="auth-visual" style={{ backgroundImage: 'url(/img/login-hero.jpg)' }}>
        <div className="auth-visual-inner">
          <div className="brand brand-light"><img className="brand-mark" src="/icon.svg" alt="" />Emca</div>
          <div>
            <h1>{kunde ? 'Ein LV, alle Händlerpreise nebeneinander.' : 'Vom Leistungsverzeichnis zum fertigen Angebot.'}</h1>
            <ul className="auth-points">{points.map(([i, t]) => <li key={t}><Icon name={i} /> {t}</li>)}</ul>
          </div>
        </div>
      </div>
      <div className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <h2>{!register ? 'Willkommen zurück' : status.firstUser ? 'Firmenkonto einrichten' : kunde ? 'Kundenkonto anlegen' : 'Konto erstellen'}</h2>
          <p className="muted">{!register ? 'Für Kunden und Mitarbeiter von ' + company + '.' : status.firstUser ? 'Sie sind die erste Person, Ihr Konto wird Administrator.' : invited ? `${company} hat ${invited.name} eingeladen.` : kunde ? 'Kostenlos. Sie brauchen keinen Zugangscode.' : choose ? 'Wofür möchten Sie Emca nutzen?' : 'Den Firmen-Zugangscode bekommen Sie von Ihrem Administrator.'}</p>
          {!status.firstUser && (
            <div className="auth-tabs">
              <button type="button" className={!register ? 'on' : ''} onClick={() => { setTab('login'); setErr(''); }}>Anmelden</button>
              <button type="button" className={register ? 'on' : ''} onClick={() => { setTab('register'); setErr(''); }}>Registrieren</button>
            </div>
          )}
          {choose ? (
            <div className="sidepick">
              <button type="button" onClick={() => setSide('kunde')}><Icon name="folder" size={22} /><span><b>Ich kaufe Material ein</b><small>LV hochladen, Händler anfragen, Preise vergleichen</small></span><Icon name="arrow" /></button>
              <button type="button" onClick={() => setSide('team')}><Icon name="truck" size={22} /><span><b>Ich arbeite bei {company}</b><small>LVs kalkulieren und Angebote schreiben</small></span><Icon name="arrow" /></button>
            </div>
          ) : <>
            {register && <label className="f"><span>Vor- und Nachname</span><input required autoComplete="name" value={f.name} onChange={set('name')} /></label>}
            {kunde && <div className="grid g2"><label className="f"><span>Firma (optional)</span><input autoComplete="organization" value={f.company} onChange={set('company')} /></label><label className="f"><span>Telefon (optional)</span><input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} /></label></div>}
            <label className="f"><span>E-Mail</span><input required type="email" autoComplete="email" value={f.email} onChange={set('email')} placeholder="name@firma.de" autoFocus={!register} /></label>
            <label className="f"><span>Passwort</span><input required type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined} value={f.password} onChange={set('password')} placeholder={register ? 'mindestens 8 Zeichen' : ''} /></label>
            {register && <>
              <label className="f"><span>Passwort wiederholen</span><input required type="password" autoComplete="new-password" value={f.password2} onChange={set('password2')} /></label>
              {!status.firstUser && !kunde && <>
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
            <button className="btn primary big-cta" disabled={busy}>{busy ? 'Einen Moment …' : register ? 'Konto erstellen' : 'Anmelden'} <Icon name="arrow" /></button>
            {register && status.portal && !status.firstUser && !invited && <button type="button" className="btn ghost" style={{ justifyContent: 'center' }} onClick={() => setSide(null)}>Andere Kontoart wählen</button>}
            {!register && (sent ? <div className="callout good">{status.reset === 'mail' ? <>Falls es zu <b>{sent}</b> ein Konto gibt, ist jetzt eine Mail mit einem Link unterwegs. Er gilt zwei Stunden.</> : <>{company} wurde benachrichtigt und schickt Ihnen einen Link für ein neues Passwort.</>}</div> : <button type="button" className="btn ghost" style={{ justifyContent: 'center' }} disabled={busy} onClick={forgot}>Passwort vergessen?</button>)}
          </>}
          {status.portal && !status.firstUser && !invite && <Link to="/boerse" className="authboerse"><Icon name="layers" /> <span>Auftragsbörse ohne Anmeldung ansehen</span> <Icon name="arrow" size={16} /></Link>}
        </form>
      </div>
    </div>
  );
}
