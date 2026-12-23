import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, docUrl, download } from '../api.js';
import { Badge, Dropzone, Field, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../App.jsx';
import { TEST } from '../testversion.js';

export default function Settings() {
  const { data, reload } = useLoad('/settings');
  const [s, setS] = useState(null);
  const [run, busy] = useAction();
  const nav = useNavigate();
  const { refreshCounts, isAdmin, reloadSettings } = useApp();
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <div className="page muted">Lade …</div>;
  if (!isAdmin) return <div className="page"><div className="head"><h1>Einstellungen</h1></div><div className="grid g2"><Team s={s} /><Password /></div></div>;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    const { ai, ...rest } = s;
    for (const k of ['default_markup', 'min_margin', 'vat_pct', 'followup_days', 'offer_validity_days']) rest[k] = Number(String(rest[k]).replace(',', '.'));
    const r = await run(() => api.put('/settings', rest), 'Einstellungen gespeichert');
    if (r) { setS(r); reload(); reloadSettings?.(); }
  };
  const dirty = Object.keys(s).some((k) => k !== 'ai' && k !== 'registration_code' && String(s[k] ?? '') !== String(data[k] ?? ''));
  const F = ({ k, label, type = 'text' }) => <Field label={label}><input type={type} value={s[k] ?? ''} onChange={set(k)} /></Field>;
  return (
    <div className="page">
      <div className="head"><h1>Einstellungen</h1></div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card stack">
          <h2>Firma (Deckblatt & Mails)</h2>
          {F({ k: 'company_name', label: 'Firmenname' })}
          <Field label="Adresse"><textarea value={s.company_address || ''} onChange={set('company_address')} /></Field>
          <div className="grid g3">{F({ k: 'company_phone', label: 'Telefon' })}{F({ k: 'company_email', label: 'E-Mail' })}{F({ k: 'company_web', label: 'Web' })}</div>
          <Field label="Einleitung Angebots-LV"><textarea value={s.offer_intro || ''} onChange={set('offer_intro')} /></Field>
          <Field label="Angebotsbedingungen (Fußzeile Deckblatt)"><textarea value={s.offer_terms || ''} onChange={set('offer_terms')} /></Field>
          <Field label="Signatur Angebotsmail"><textarea value={s.signature || ''} onChange={set('signature')} /></Field>
        </div>
        <div className="stack">
          {!TEST && <>
          <Team s={s} onCode={(c) => setS({ ...s, registration_code: c })} />
          <PortalUsers on={Boolean(s.portal_enabled)} toggle={set('portal_enabled')} />
          <Password />
          <MobileSetup />
          </>}
          <div className="card stack">
            <h2>Kalkulation & Ablauf</h2>
            <div className="grid g3">
              {F({ k: 'default_markup', label: 'Standard-Aufschlag %' })}{F({ k: 'min_margin', label: 'Mindestmarge %' })}{F({ k: 'vat_pct', label: 'MwSt. %' })}
              {F({ k: 'followup_days', label: 'Nachfassen nach Tagen' })}{F({ k: 'offer_validity_days', label: 'Angebot gültig (Tage)' })}
              <label className="row" style={{ alignSelf: 'end' }}><input type="checkbox" checked={Boolean(s.show_hochbau)} onChange={set('show_hochbau')} /> Hochbau-Modus anbieten</label>
            </div>
          </div>
          <div className="card stack">
            <h2>Standard-Deckblatt</h2>
            <div className="muted small">Wird jedem Angebot vorangestellt (PDF oder Bild). Projektbezogene Deckblätter gehen in der Projektakte. Ohne Datei wird ein Deckblatt aus den Firmendaten erzeugt.</div>
            {s.cover_document_id ? <div className="row"><Badge color="green">hinterlegt</Badge><a href={docUrl(s.cover_document_id)} target="_blank" rel="noreferrer">ansehen</a><button className="btn sm" onClick={async () => { await run(() => api.put('/settings', { cover_document_id: null })); reload(); }}>entfernen</button></div> : null}
            <Dropzone accept=".pdf,.png,.jpg,.jpeg" onFiles={async (f) => { await run(() => api.upload('/settings/cover', f[0]), 'Deckblatt gespeichert'); reload(); }} label="Deckblatt hochladen" />
          </div>
          {!TEST && (
          <div className="card stack">
            <h2>KI {s.ai?.enabled ? <Badge color="green">aktiv</Badge> : <Badge color="yellow">aus</Badge>}</h2>
            <div className="muted small">Mit Claude-API-Key werden LVs, Scans, Lieferantenangebote und Pläne per KI gelesen. Ohne Key arbeitet die App mit Regel-Erkennung und manuellen Schritten. KI-Ergebnisse werden immer markiert und vom Benutzer bestätigt.</div>
            {s.ai?.source === 'env' ? <div className="callout">API-Key über Umgebungsvariable ANTHROPIC_API_KEY gesetzt.</div> : F({ k: 'ai_api_key', label: 'Anthropic API-Key', type: 'password' })}
            <div className="grid g2">
              <Field label="Modell"><input value={s.ai_model || ''} onChange={set('ai_model')} /></Field>
              <Field label="Gründlichkeit"><select value={s.ai_effort} onChange={set('ai_effort')}><option value="low">schnell</option><option value="medium">ausgewogen</option><option value="high">gründlich</option></select></Field>
            </div>
            <label className="row"><input type="checkbox" checked={s.ai_enabled !== false} onChange={set('ai_enabled')} /> KI verwenden</label>
          </div>
          )}
          <div className="card stack">
            <h2>Daten</h2>
            <div className="row">
              {!TEST && <button className="btn" onClick={() => run(() => download('/backup', 'backup.sqlite'), 'Backup heruntergeladen')}><Icon name="download" /> Datensicherung herunterladen</button>}
              <button className="btn" onClick={async () => { const r = await run(() => api.post('/demo'), 'Demo-Daten geladen'); if (r) { refreshCounts?.(); nav(`/projekte/${r.project_id}?tab=lv`); } }}>Beispieldaten laden</button>
            </div>
            <div className="muted small">Demo: 6 Lieferanten, Produkte, Preishistorie, Wissen und ein Beispielprojekt mit analysiertem LV (alle als „(Demo)“ gekennzeichnet).</div>
          </div>
        </div>
      </div>
      {dirty && <div className="selbar"><b className="grow">Nicht gespeicherte Änderungen</b><button className="btn ghost" onClick={() => setS(data)}>Verwerfen</button><button className="btn primary" disabled={busy} onClick={save}>Speichern</button></div>}
    </div>
  );
}

function MobileSetup() {
  const { data } = useLoad('/mobile-info');
  return (
    <div className="card stack">
      <h2>iPhone-App einrichten</h2>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        {data?.qr && <div className="qr" style={{ background: '#fff', padding: 6, borderRadius: 10, width: 150, flex: 'none' }} dangerouslySetInnerHTML={{ __html: data.qr }} />}
        <ol className="small grow" style={{ margin: 0, paddingLeft: 18 }}>
          <li>iPhone im selben WLAN wie dieser Rechner.</li>
          <li>QR-Code mit der Kamera scannen oder in Safari öffnen:<br />{(data?.urls || []).map((u) => <b key={u} style={{ display: 'block' }}>{u}</b>)}{data && !data.urls.length && <span className="muted">keine Netzwerkadresse gefunden</span>}</li>
          <li>In Safari <b>Teilen</b>  → <b>„Zum Home-Bildschirm“</b>.</li>
          <li>Emca startet dann wie eine App – mit Kamera-Upload für LVs, Lieferantenangebote und Pläne.</li>
        </ol>
      </div>
      {data && !data.secure && <div className="muted small">Tipp: Für unterwegs (außerhalb des WLANs) den Server über HTTPS erreichbar machen (z. B. Reverse-Proxy oder VPN).</div>}
    </div>
  );
}

const ROLE_OPTS = [['innendienst', 'Innendienst'], ['aussendienst', 'Außendienst'], ['admin', 'Admin']];

/** Team: Mitarbeiter (Innen-/Außendienst) verwalten, Firmen-Zugangscode für Registrierung. */
function Team({ s, onCode }) {
  const { isAdmin, user } = useApp();
  const users = useLoad('/users');
  const [nu, setNu] = useState(null);
  const [run] = useAction();
  const ask = useAsk();
  const patch = async (u, b, msg) => { await run(() => api.patch(`/users/${u.id}`, b), msg); users.reload(); };
  return (
    <div className="card stack">
      <div className="sechead"><h2>Team</h2>{isAdmin && <button className="btn sm" onClick={() => setNu({ name: '', email: '', role: 'innendienst', password: '' })}><Icon name="plus" size={15} /> Mitarbeiter</button>}</div>
      {isAdmin && (
        <div className="callout">
          Neue Kollegen registrieren sich selbst mit dem <b>Firmen-Zugangscode</b>:
          <div className="row" style={{ marginTop: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.2em' }}>{s.registration_code}</span>
            <button className="btn sm" onClick={async () => { if (!(await ask({ title: 'Neuen Code erzeugen?', text: 'Der bisherige Code gilt danach nicht mehr.', ok: 'Neuen Code erzeugen' }))) return; const r = await run(() => api.post('/settings/registration-code'), 'Neuer Code erzeugt – der alte gilt nicht mehr'); if (r) onCode?.(r.registration_code); }}>Neuen Code erzeugen</button>
          </div>
        </div>
      )}
      <div className="list">{(users.data || []).map((u) => (
        <div key={u.id} className="row" style={{ opacity: u.active ? 1 : 0.5 }}>
          <span className="avatar" style={{ width: 32, height: 32 }}>{u.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>
          <div className="grow"><b>{u.name}</b>{u.id === user.id && <span className="muted small"> (Sie)</span>}<div className="muted small">{u.email}{u.last_login ? ` · zuletzt ${new Date(u.last_login + 'Z').toLocaleDateString('de-DE')}` : ''}</div></div>
          {isAdmin && u.id !== user.id ? <>
            <select style={{ width: 140, minHeight: 34, padding: '4px 8px' }} value={u.role} onChange={(e) => patch(u, { role: e.target.value }, 'Rolle geändert')}>{ROLE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button className="btn sm" onClick={async () => { const pw = await ask({ title: `Neues Passwort für ${u.name}`, text: 'Diese Person wird danach überall abgemeldet und meldet sich mit dem neuen Passwort an.', input: 'Passwort (mind. 8 Zeichen)', ok: 'Passwort setzen' }); if (pw) patch(u, { password: pw }, 'Passwort gesetzt'); }}>Passwort</button>
            <button className="btn sm" onClick={() => patch(u, { active: u.active ? 0 : 1 }, u.active ? 'Deaktiviert' : 'Aktiviert')}>{u.active ? 'Sperren' : 'Freigeben'}</button>
          </> : <span className="chip">{u.role_label}</span>}
        </div>
      ))}</div>
      {nu && (
        <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div className="grid g2">
            <Field label="Name"><input value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
            <Field label="E-Mail"><input type="email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
            <Field label="Rolle"><select value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}>{ROLE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Start-Passwort"><input value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} placeholder="mind. 8 Zeichen" /></Field>
          </div>
          <div className="row"><button className="btn primary" onClick={async () => { const r = await run(() => api.post('/users', nu), 'Mitarbeiter angelegt'); if (r) { setNu(null); users.reload(); } }}>Anlegen</button><button className="btn ghost" onClick={() => setNu(null)}>Abbrechen</button></div>
        </div>
      )}
    </div>
  );
}

/** Kundenbereich ein/aus und Kundenkonten verwalten. */
function PortalUsers({ on, toggle }) {
  const { data, reload } = useLoad('/portal-users');
  const [q, setQ] = useState('');
  const [run] = useAction();
  const ask = useAsk();
  const patch = async (u, b, msg) => { if (await run(() => api.patch(`/portal-users/${u.id}`, b), msg)) reload(); };
  const list = (data || []).filter((u) => !q || `${u.name} ${u.company || ''} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card stack">
      <h2>Kundenbereich und Auftragsbörse</h2>
      <label className="checkline"><input type="checkbox" checked={on} onChange={toggle} /><span>Kunden dürfen sich registrieren, LVs schicken und Aufträge ausschreiben</span></label>
      {data?.length > 8 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kundenkonto suchen" />}
      {data?.length ? <div className="list">{list.slice(0, 30).map((u) => (
        <div key={u.id} className="row" style={{ opacity: u.active ? 1 : 0.5 }}><div className="grow"><b>{u.company || u.name}</b><div className="muted small">{u.name} · {u.email}</div></div>
          <button className="btn sm" onClick={async () => { const pw = await ask({ title: `Neues Passwort für ${u.name}`, text: 'Bitte vorher prüfen, dass wirklich dieser Kunde danach fragt.', input: 'Neues Passwort (mind. 8 Zeichen)', ok: 'Setzen' }); if (pw) patch(u, { password: pw }, 'Passwort gesetzt'); }}>Passwort</button>
          <button className="btn sm" onClick={() => patch(u, { active: u.active ? 0 : 1 }, u.active ? 'Gesperrt' : 'Freigegeben')}>{u.active ? 'Sperren' : 'Freigeben'}</button></div>
      ))}</div> : <div className="muted small">Noch keine Kundenkonten. Kunden laden Sie in der Kundenakte ein.</div>}
    </div>
  );
}

function Password() {
  const [f, setF] = useState({ current: '', password: '' });
  const [run, busy] = useAction();
  return (
    <div className="card stack">
      <h2>Mein Passwort</h2>
      <Field label="Aktuelles Passwort"><input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <Field label="Neues Passwort"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="mind. 8 Zeichen" /></Field>
      <button className="btn primary" disabled={busy || !f.current || !f.password} onClick={async () => { const r = await run(() => api.post('/auth/password', f), 'Passwort geändert'); if (r) setF({ current: '', password: '' }); }}>Ändern</button>
    </div>
  );
}
