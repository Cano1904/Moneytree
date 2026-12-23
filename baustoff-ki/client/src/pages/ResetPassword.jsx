// Neues Passwort über einen Link setzen – auch für das erste Passwort eines neuen Betriebs
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { Field } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function ResetPassword({ onDone }) {
  const { token } = useParams();
  const [who, setWho] = useState(null);
  const [pw, setPw] = useState(['', '']);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/auth/reset/${token}`).then(setWho).catch((e) => setErr(e.message)); }, [token]);
  const submit = async (e) => {
    e.preventDefault();
    if (pw[0] !== pw[1]) { setErr('Die Passwörter stimmen nicht überein'); return; }
    setBusy(true); setErr('');
    try { await api.post('/auth/reset', { token, password: pw[0] }); onDone(); } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <div className="auth solo"><div className="auth-panel"><form className="auth-card" onSubmit={submit}>
      <div className="brand"><img className="brand-mark" src="/icon.svg" alt="" />Emca</div>
      {who && <>
        <h2>{who.first ? `Willkommen, ${who.name.split(' ')[0]}` : 'Neues Passwort'}</h2>
        <p className="muted">{who.first ? `Legen Sie Ihr Passwort fest, dann ist ${who.company} startklar.` : 'Danach sind Sie hier angemeldet. Auf anderen Geräten melden Sie sich mit dem neuen Passwort neu an.'}</p>
        <input type="email" readOnly value={who.email} autoComplete="username" aria-label="E-Mail" />
        <Field label="Neues Passwort"><input required autoFocus type="password" minLength={8} autoComplete="new-password" placeholder="mindestens 8 Zeichen" value={pw[0]} onChange={(e) => setPw([e.target.value, pw[1]])} /></Field>
        <Field label="Passwort wiederholen"><input required type="password" autoComplete="new-password" value={pw[1]} onChange={(e) => setPw([pw[0], e.target.value])} /></Field>
      </>}
      {err && <div className="auth-error"><Icon name="alert" size={16} /> {err}</div>}
      {who ? <button className="btn primary big-cta" disabled={busy}>Passwort speichern <Icon name="arrow" /></button> : <Link to="/" className="btn">Zur Anmeldung</Link>}
    </form></div></div>
  );
}
