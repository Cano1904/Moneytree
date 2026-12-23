import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, docUrl, download } from '../api.js';
import { Badge, Dropzone, Empty, Field, Menu, Modal, copyText, useAction, useAsk, useLoad, useToast } from '../components/ui.jsx';
import { PushToggle } from '../components/Bell.jsx';
import { absUrl, mailto } from '../links.js';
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
  if (!isAdmin) return <div className="page"><div className="head"><h1>Einstellungen</h1></div><div className="grid g2" style={{ alignItems: 'start' }}><Team s={s} /><div className="stack"><PushToggle /><Password /></div></div></div>;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    const { ai, base, main, mail, mail_ready: ready, ...rest } = s;
    for (const k of ['default_markup', 'min_margin', 'vat_pct', 'followup_days', 'offer_validity_days']) rest[k] = Number(String(rest[k]).replace(',', '.'));
    const r = await run(() => api.put('/settings', rest), 'Einstellungen gespeichert');
    if (r) { setS(r); reload(); reloadSettings?.(); }
  };
  const dirty = Object.keys(s).some((k) => !['ai', 'registration_code', 'mail', 'mail_ready'].includes(k) && String(s[k] ?? '') !== String(data[k] ?? ''));
  const F = ({ k, label, type = 'text' }) => <Field label={label}><input type={type} value={s[k] ?? ''} onChange={set(k)} /></Field>;
  return (
    <div className="page">
      <div className="head"><h1>Einstellungen</h1></div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="stack">
        <div className="card stack">
          <h2>Firma (Deckblatt & Mails)</h2>
          {F({ k: 'company_name', label: 'Firmenname' })}
          <Field label="Adresse"><textarea value={s.company_address || ''} onChange={set('company_address')} /></Field>
          <div className="grid g3">{F({ k: 'company_phone', label: 'Telefon' })}{F({ k: 'company_email', label: 'E-Mail' })}{F({ k: 'company_web', label: 'Web' })}</div>
          <Field label="Einleitung Angebots-LV"><textarea value={s.offer_intro || ''} onChange={set('offer_intro')} /></Field>
          <Field label="Angebotsbedingungen (Fußzeile Deckblatt)"><textarea value={s.offer_terms || ''} onChange={set('offer_terms')} /></Field>
          <Field label="Signatur Angebotsmail"><textarea value={s.signature || ''} onChange={set('signature')} /></Field>
        </div>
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
            <AiTest dirty={dirty} />
          </div>
          )}
        </div>
        <div className="stack">
          {!TEST && <>
          <Team s={s} onCode={(c) => setS({ ...s, registration_code: c })} />
          <PortalUsers on={Boolean(s.portal_enabled)} toggle={set('portal_enabled')} />
          <PushToggle />
          <Password />
          <MobileSetup />
          {s.main && <Mailserver mail={s.mail} onChange={reload} />}
          {s.main && <Betriebe />}
          </>}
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
  const [link, makeLink] = useResetLink();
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
            <Menu className="ghost sm" title={`Mehr zu ${u.name}`} items={[
              { label: 'Link für neues Passwort', icon: 'lock', onClick: () => makeLink(u) },
              { label: u.active ? 'Sperren' : 'Freigeben', icon: u.active ? 'x' : 'check', onClick: () => patch(u, { active: u.active ? 0 : 1 }, u.active ? 'Gesperrt' : 'Freigegeben') },
            ]} />
            {u.role !== 'admin' && <div className="rights">
              <label className="checkline"><input type="checkbox" checked={u.see_ek !== 0} onChange={(e) => patch(u, { see_ek: e.target.checked ? 1 : 0 }, 'Rechte geändert')} /><span>sieht Einkaufspreise und Marge</span></label>
              <label className="checkline"><input type="checkbox" checked={!u.own_only} onChange={(e) => patch(u, { own_only: e.target.checked ? 0 : 1 }, 'Rechte geändert')} /><span>sieht alle Kunden und LVs, nicht nur die eigenen</span></label>
            </div>}
          </> : <span className="chip">{u.role_label}</span>}
        </div>
      ))}</div>
      {link}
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
  const [link, makeLink] = useResetLink();
  const patch = async (u, b, msg) => { if (await run(() => api.patch(`/portal-users/${u.id}`, b), msg)) reload(); };
  const list = (data || []).filter((u) => !q || `${u.name} ${u.company || ''} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card stack">
      <h2>Kundenbereich und Auftragsbörse</h2>
      <label className="checkline"><input type="checkbox" checked={on} onChange={toggle} /><span>Kunden dürfen sich registrieren, LVs schicken und Aufträge ausschreiben</span></label>
      {data?.length > 8 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kundenkonto suchen" />}
      {data?.length ? <div className="list">{list.slice(0, 30).map((u) => (
        <div key={u.id} className="row" style={{ opacity: u.active ? 1 : 0.5 }}><div className="grow"><b>{u.company || u.name}</b><div className="muted small">{u.name} · {u.email}</div></div>
          <button className="btn sm" onClick={() => makeLink(u)}>Neues Passwort</button>
          <button className="btn sm" onClick={() => patch(u, { active: u.active ? 0 : 1 }, u.active ? 'Gesperrt' : 'Freigegeben')}>{u.active ? 'Sperren' : 'Freigeben'}</button></div>
      ))}</div> : <div className="muted small">Noch keine Kundenkonten. Kunden laden Sie in der Kundenakte ein.</div>}
      {link}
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

/** Link erzeugen und weitergeben, mit dem jemand selbst ein neues Passwort setzt. */
function useResetLink() {
  const [x, setX] = useState(null);
  const [run] = useAction();
  const make = async (u) => { const r = await run(() => api.post(`/users/${u.id}/reset-link`)); if (r) setX({ u, url: absUrl(r.link) }); };
  return [x && <LinkDialog title={`Neues Passwort für ${x.u.name}`} text="Bitte nur an diese Person schicken. Der Link gilt 24 Stunden und nur einmal. Das bisherige Passwort bleibt gültig, bis ein neues gesetzt ist." url={x.url} to={x.u.email} subject="Ihr neues Passwort für Emca" body={`Guten Tag ${x.u.name},\n\nüber diesen Link setzen Sie ein neues Passwort (gilt 24 Stunden):\n${x.url}\n\nFreundliche Grüße`} onClose={() => setX(null)} />, make];
}
function LinkDialog({ title, text, url, to, subject, body, onClose }) {
  const toast = useToast();
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={async () => { if (await copyText(url)) toast('Link kopiert', 'ok'); }}><Icon name="copy" /> Link kopieren</button><a className="btn primary" href={mailto(to, subject, body)}><Icon name="mail" /> Mail vorbereiten</a></>}>
      <p>{text}</p>
      <input readOnly value={url} aria-label="Link" onFocus={(e) => e.target.select()} />
    </Modal>
  );
}

function AiTest({ dirty }) {
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const test = async () => { setBusy(true); setR(null); try { const x = await api.post('/ai/test'); setR(x.ok ? { ok: true, text: `Die KI antwortet richtig (${String(x.seconds).replace('.', ',')} Sekunden).` } : { text: 'Die KI antwortet, hat die Testzeile aber falsch gelesen. Bitte ein anderes Modell oder „gründlich“ einstellen.' }); } catch (e) { setR({ text: e.message }); } finally { setBusy(false); } };
  return (
    <>
      <div className="row"><button className="btn" disabled={busy || dirty} onClick={test}><Icon name="sparkles" size={16} /> {busy ? 'Wird getestet …' : 'KI testen'}</button><span className="muted small">{dirty ? 'Bitte erst speichern.' : 'Schickt eine kurze Testzeile. Kostet Bruchteile eines Cents.'}</span></div>
      {r && <div className={`callout ${r.ok ? 'good' : 'err'}`}>{r.text}</div>}
    </>
  );
}

/** Eigener Mailversand, damit „Passwort vergessen“ ohne Hilfe funktioniert. */
function Mailserver({ mail, onChange }) {
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="card stack">
      <h2>Mailversand {mail ? <Badge color="green">eingerichtet</Badge> : <Badge>aus</Badge>}</h2>
      <div className="muted small">Nur für „Passwort vergessen“. Mit eigenem Mailserver kommt der Link automatisch, sonst bekommen die Administratoren eine Meldung und geben den Link weiter. Angebote und Bestellungen verschicken Sie weiterhin selbst.</div>
      {!f ? <div className="row"><button className="btn" onClick={() => setF({ host: mail?.host || '', port: mail?.port || 587, user: mail?.user || '', from: mail?.from || '', pass: '' })}>{mail ? 'Ändern' : 'Einrichten'}</button>{mail && <><button className="btn" disabled={busy} onClick={() => run(() => api.post('/mail/test'), (r) => `Testmail an ${r.to} gesendet`)}>Testmail an mich</button><button className="btn ghost" onClick={async () => { if (await run(() => api.put('/mail', {}), 'Mailversand ausgeschaltet')) onChange(); }}>Ausschalten</button></>}</div>
        : <>
          <div className="grid g2">
            <Field label="Mailserver (SMTP)"><input value={f.host} onChange={set('host')} placeholder="smtp.firma.de" autoComplete="off" /></Field>
            <Field label="Port"><select value={f.port} onChange={set('port')}><option value={587}>587 (üblich)</option><option value={465}>465</option><option value={2525}>2525</option><option value={25}>25</option></select></Field>
            <Field label="Benutzername"><input value={f.user} onChange={set('user')} autoComplete="off" /></Field>
            <Field label="Passwort"><input type="password" value={f.pass} onChange={set('pass')} autoComplete="new-password" placeholder={mail?.has_pass ? 'unverändert' : ''} /></Field>
            <Field label="Absender"><input type="email" value={f.from} onChange={set('from')} placeholder="emca@firma.de" /></Field>
          </div>
          <div className="row"><button className="btn primary" disabled={busy || !f.host || !f.from} onClick={async () => { if (await run(() => api.put('/mail', f), 'Gespeichert. Bitte eine Testmail schicken.')) { setF(null); onChange(); } }}>Speichern</button><button className="btn ghost" onClick={() => setF(null)}>Abbrechen</button></div>
        </>}
    </div>
  );
}

/** Weitere Betriebe in derselben Installation, jeder mit eigenen Daten. */
function Betriebe() {
  const { data, reload } = useLoad('/betriebe');
  const [f, setF] = useState(null);
  const [link, setLink] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const show = (b, url) => setLink({ name: b.name, url: absUrl(url), to: b.email });
  return (
    <div className="card stack">
      <div className="sechead"><h2>Weitere Betriebe</h2><button className="btn sm" onClick={() => setF({ name: '', admin_name: '', email: '' })}><Icon name="plus" size={15} /> Betrieb</button></div>
      <div className="muted small">Jeder Betrieb hat eigene Kunden, Preise, Mitarbeiter und Dateien. Niemand sieht die Daten des anderen, auch Sie nicht.</div>
      {data?.length ? <div className="list">{data.map((b) => (
        <div key={b.slug} className="row" style={{ opacity: b.active ? 1 : 0.55 }}><div className="grow"><b>{b.name}</b><div className="muted small">{b.last ? `${b.users} Mitarbeiter` : 'noch nicht eingerichtet'} · {location.host}{b.link}</div></div>
          <Menu className="ghost sm" title={`Mehr zu ${b.name}`} items={[
            { label: 'Startadresse kopieren', icon: 'copy', onClick: () => run(() => copyText(absUrl(b.link)), 'Kopiert') },
            !b.last && { label: 'Einrichtungslink neu erstellen', icon: 'lock', onClick: async () => { const r = await run(() => api.post(`/betriebe/${b.slug}/link`)); if (r) show(b, r.link); } },
            { label: b.active ? 'Sperren' : 'Freigeben', icon: b.active ? 'x' : 'check', danger: Boolean(b.active), onClick: async () => { if (!b.active || await ask({ title: `${b.name} sperren?`, text: 'Niemand aus diesem Betrieb kann sich dann anmelden. Die Daten bleiben erhalten.', ok: 'Sperren', danger: true })) { await run(() => api.patch(`/betriebe/${b.slug}`, { active: b.active ? 0 : 1 })); reload(); } } },
          ]} /></div>
      ))}</div> : <Empty>Noch keine weiteren Betriebe.</Empty>}
      {f && <Modal title="Neuer Betrieb" onClose={() => setF(null)} footer={<><button className="btn" onClick={() => setF(null)}>Abbrechen</button><button className="btn primary" disabled={busy || !f.name.trim() || !f.admin_name.trim() || !f.email.trim()} onClick={async () => { const r = await run(() => api.post('/betriebe', f), 'Betrieb angelegt'); if (r) { show(f, r.link); setF(null); reload(); } }}>Anlegen</button></>}>
        <div className="stack"><Field label="Firma"><input autoFocus value={f.name} onChange={set('name')} /></Field><Field label="Administrator (Vor- und Nachname)"><input value={f.admin_name} onChange={set('admin_name')} /></Field><Field label="E-Mail des Administrators"><input type="email" value={f.email} onChange={set('email')} /></Field></div>
      </Modal>}
      {link && <LinkDialog title={`${link.name} einrichten`} text="Diesen Link an den Administrator schicken. Damit legt er sein Passwort fest und startet. Er gilt 14 Tage." url={link.url} to={link.to} subject="Ihr Zugang zu Emca" body={`Guten Tag,\n\nIhr Zugang für ${link.name} ist vorbereitet. Über diesen Link legen Sie Ihr Passwort fest (gilt 14 Tage):\n${link.url}\n\nFreundliche Grüße`} onClose={() => setLink(null)} />}
    </div>
  );
}
