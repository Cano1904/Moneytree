// Ein LV von Anfang bis Ende: Preise → Lieferanten → Angebot, dazu die Unterlagen. Oben steht immer der nächste Schritt.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, docUrl } from '../api.js';
import { Badge, Dropzone, Empty, Field, Menu, Seg, Tabs, TextInput, useAction, useAsk, useLoad } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import LvWorkspace, { LvUpload } from '../components/LvWorkspace.jsx';
import RequestsPanel from '../components/RequestsPanel.jsx';
import OfferBuilder from '../components/OfferBuilder.jsx';
import { PROJECT_STATUS, DOC_CATEGORIES, FINAL_STATUS, nextStep, phaseOf, statusLabel } from '../../../shared/status.js';
import { MODES } from '../../../shared/groups.js';
import { fmtDate, fmtDateTime } from '../../../shared/format.js';
import { useApp } from '../App.jsx';
import PortalBox from '../components/PortalBox.jsx';
import OrdersPanel from '../components/OrdersPanel.jsx';
import LostDialog from '../components/LostDialog.jsx';
import LvReadOnly from '../components/LvReadOnly.jsx';
import { lostLabel } from '../../../shared/order.js';

// Alte Reiter-Namen (Lesezeichen, Links) auf die vier Bereiche abbilden
const ALIAS = { anfragen: 'lieferanten', uebersicht: 'unterlagen', plaene: 'unterlagen', akte: 'unterlagen', verlauf: 'unterlagen' };

export default function Project() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { data: p, reload } = useLoad(`/projects/${id}`, [id]);
  const [run] = useAction();
  const ask = useAsk();
  const nav = useNavigate();
  const { state: navState } = useLocation();
  const { refreshCounts, showHochbau, isAdmin, openFieldNote, canEk } = useApp();
  const [lost, setLost] = useState(false);
  if (!p) return <div className="page muted">Lade …</div>;
  const patch = async (b) => { const ok = await run(() => api.patch(`/projects/${id}`, b)); reload(); refreshCounts?.(); return ok; };
  const refresh = async () => { await reload(); refreshCounts?.(); };

  const sum = (k) => p.lvs.reduce((s, l) => s + l.totals[k], 0);
  const last = p.offers[0];
  const lastLv = last && p.lvs.find((l) => l.id === last.lv_id);
  const stale = Boolean(last && lastLv && Math.abs(lastLv.totals.net - last.total_net) > 0.01);
  const today = new Date().toISOString().slice(0, 10);
  const followup = p.followups.filter((f) => f.status === 'offen').map((f) => f.due_date).sort()[0] || null;
  const step = nextStep({ status: p.status, positions: sum('count'), missing: sum('missing'), openRequests: p.requests.filter((r) => r.waiting).length, offer: last ? { sent: last.status === 'versendet', stale } : null, followup, today });
  const phase = phaseOf(p.status);
  const raw = sp.get('tab');
  const tab = ALIAS[raw] || raw || (p.status === 'auftrag' ? 'auftrag' : canEk && (['fertig', 'kunde'].includes(phase.id) || (FINAL_STATUS.includes(p.status) && last)) ? 'angebot' : 'lv');
  const setTab = (t) => setSp({ tab: t });
  const tabs = [
    p.status === 'auftrag' && { id: 'auftrag', label: 'Auftrag', icon: 'box' },
    { id: 'lv', label: canEk ? 'Preise' : 'LV', icon: canEk ? 'euro' : 'list' },
    canEk && { id: 'lieferanten', label: 'Lieferanten', icon: 'truck', count: p.requests.length },
    canEk && { id: 'angebot', label: 'Angebot', icon: 'file', count: p.offers.length },
    { id: 'unterlagen', label: 'Unterlagen', icon: 'folder' },
  ].filter(Boolean);
  const showDetect = showHochbau && p.detected_mode && p.detected_mode !== p.mode && p.detected_confidence >= 0.6;
  const phone = p.contact_phone || p.customer_phone;
  return (
    <div className="page project">
      <div className="phead">
        <div className="grow">
          <div className="row crumbs"><span className="muted small">{p.customer_id ? <Link to={`/kunden/${p.customer_id}`}>{p.customer_name}</Link> : <Link to="/projekte">LVs</Link>}<span className="hide-mobile"> › {p.number}</span></span>
            <Badge color={phase.color}>{phase.label}</Badge>
            {p.due_date && phase.id !== 'kunde' && !FINAL_STATUS.includes(p.status) && <Badge color={p.due_date <= today ? 'red' : 'gray'}>Abgabe {fmtDate(p.due_date)}</Badge>}
          </div>
          <h1>{p.name}</h1>
          {p.status === 'verloren' && <button type="button" className="linkbtn" onClick={() => setLost(true)}>{p.lost_reason ? `Verloren: ${lostLabel(p.lost_reason)}${p.lost_note ? ` (${p.lost_note})` : ''}` : 'Grund eintragen, warum es verloren ging'}</button>}
        </div>
        <Menu title="Weitere Aktionen" className="ghost" items={[
          phone && { label: `Anrufen: ${phone}`, icon: 'phone', href: `tel:${phone}` },
          { label: 'Nachricht ans Büro', icon: 'send', onClick: () => openFieldNote({ project: p }) },
          { label: 'Projektdaten bearbeiten', icon: 'edit', onClick: () => setTab('unterlagen') },
          !FINAL_STATUS.includes(p.status) && { label: 'Auftrag erhalten', icon: 'check', onClick: async () => { if (await patch({ status: 'auftrag' })) setTab('auftrag'); } },
          !FINAL_STATUS.includes(p.status) && { label: 'Verloren', icon: 'x', onClick: () => setLost(true) },
          FINAL_STATUS.includes(p.status) && { label: 'Wieder öffnen', icon: 'refresh', onClick: () => patch({ status: last?.status === 'versendet' ? 'nachfassen' : 'kalkulation' }) },
          isAdmin && { label: 'Projekt löschen', icon: 'trash', danger: true, onClick: async () => { if (await ask({ title: `„${p.name}“ löschen?`, text: 'LVs, Preise, Anfragen und Angebote dieses Projekts werden endgültig gelöscht.', ok: 'Endgültig löschen', danger: true }) && await run(() => api.del(`/projects/${id}`), 'Projekt gelöscht')) { refreshCounts?.(); nav(p.customer_id ? `/kunden/${p.customer_id}` : '/projekte'); } } },
        ]} />
      </div>
      {showDetect && (
        <div className="callout warn" style={{ marginBottom: 12 }}>
          Das LV wirkt eher wie <b>{MODES[p.detected_mode].label}</b>. Eingestellt ist <b>{MODES[p.mode].label}</b>.{' '}
          <button className="btn sm" onClick={() => patch({ mode: p.detected_mode })}>Umstellen</button>
        </div>
      )}
      {p.source === 'portal' && <PortalBox project={p} />}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {canEk && step && step.tab !== tab && tab !== 'unterlagen' && !(step.id === 'preise') && (
        <div className={`nextstep ${step.waiting ? 'wait' : ''}`}><Icon name={step.waiting ? 'clock' : 'check'} /><b className="grow">{step.label}</b><button className={`btn ${step.waiting ? '' : 'primary'}`} onClick={() => setTab(step.tab)}>{step.action} <Icon name="arrow" size={16} /></button></div>
      )}
      {navState?.warnings?.length > 0 && tab === 'lv' && <div className="callout warn" style={{ marginBottom: 12 }}><b>Bitte beim Einlesen prüfen:</b> {navState.warnings.join(' · ')}</div>}
      {tab === 'auftrag' && p.status === 'auftrag' && <OrdersPanel projectId={p.id} onChange={refresh} />}
      {tab === 'lv' && <LvTab p={p} reloadProject={refresh} lvParam={sp.get('lv')} onSupplier={() => setTab('lieferanten')} />}
      {tab === 'lieferanten' && <RequestsPanel projectId={p.id} onChange={refresh} goPrices={() => setTab('lv')} />}
      {tab === 'angebot' && <OfferBuilder project={p} stale={stale} reload={refresh} goPrices={() => setTab('lv')} setStatus={async (status) => { if (status === 'verloren') setLost(true); else if (await patch({ status }) && status === 'auftrag') setTab('auftrag'); }} />}
      {lost && <LostDialog name={p.name} initialNote={p.lost_note || ''} onClose={() => setLost(false)} onSave={async (x) => { if (await patch({ status: 'verloren', lost_reason: x.lost_reason, lost_note: x.note })) setLost(false); }} />}
      {tab === 'unterlagen' && <Files p={p} patch={patch} reload={reload} nav={nav} onLost={() => setLost(true)} />}
    </div>
  );
}

function LvTab({ p, reloadProject, lvParam, onSupplier }) {
  const [lvId, setLvId] = useState(Number(lvParam) || p.lvs.at(-1)?.id || null);
  const [showUpload, setShowUpload] = useState(!p.lvs.length);
  useEffect(() => { if (!p.lvs.some((l) => l.id === lvId)) { setLvId(p.lvs.at(-1)?.id || null); if (!p.lvs.length) setShowUpload(true); } }, [p.lvs, lvId]);
  const [run] = useAction();
  const { canEk } = useApp();
  const opened = async (r) => { await reloadProject(); setLvId(r.lvId); setShowUpload(false); };
  return (
    <div className="stack">
      {p.lvs.length > 1 && !showUpload && <div className="row">{p.lvs.map((l) => <button key={l.id} className={`pill ${l.id === lvId ? 'on' : ''}`} onClick={() => setLvId(l.id)}>{l.name} ({l.totals.count})</button>)}</div>}
      {showUpload ? <>
        {p.lvs.length > 0 && <button className="btn sm ghost" onClick={() => setShowUpload(false)}><Icon name="x" size={16} /> Abbrechen</button>}
        <LvUpload projectId={p.id} onDone={opened} onEmpty={async () => { const r = await run(() => api.post(`/projects/${p.id}/lvs`, { name: 'LV' })); if (r) opened(r); }} />
      </> : lvId && !canEk ? <LvReadOnly key={lvId} lvId={lvId} /> : lvId && <LvWorkspace key={lvId} lvId={lvId} onChange={reloadProject} onDeleted={reloadProject} onUploadMore={() => setShowUpload(true)} onSupplier={onSupplier} />}
    </div>
  );
}

function Files({ p, patch, reload, nav, onLost }) {
  const [cat, setCat] = useState('anhang');
  const [run, busy] = useAction();
  const ask = useAsk();
  const team = useLoad('/users');
  const { showHochbau } = useApp();
  const groups = Object.keys(DOC_CATEGORIES).map((k) => [k, p.documents.filter((d) => d.category === k)]).filter(([, l]) => l.length);
  const F = ({ k, label, type }) => <Field label={label}><TextInput type={type} value={p[k] || ''} onCommit={(v) => patch({ [k]: v })} /></Field>;
  const add = async (files) => {
    if (cat === 'plan') { const r = await run(() => api.upload(`/projects/${p.id}/plans`, files[0]), 'Plan gespeichert'); if (r) nav(`/plan/${r.id}`); return; }
    await run(() => api.upload(`/projects/${p.id}/documents`, files, { category: cat }, 'files'), `${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'} abgelegt`);
    reload();
  };
  const coverDocs = p.documents.filter((d) => d.category === 'deckblatt' || /pdf|image/.test(d.mime));
  return (
    <div className="grid g2">
      <div className="stack">
        <div className="card">
          <h2>Projektdaten</h2>
          <div className="grid g2">
            {F({ k: 'name', label: 'Bauvorhaben' })}
            <Field label="Kunde"><TextInput value={p.customer_name || ''} onCommit={(v) => patch({ customer_name: v })} /></Field>
            {F({ k: 'contact_name', label: 'Ansprechpartner' })}
            {F({ k: 'contact_phone', label: 'Telefon', type: 'tel' })}
            {F({ k: 'contact_email', label: 'E-Mail', type: 'email' })}
            {F({ k: 'site', label: 'Baustelle' })}
            {F({ k: 'due_date', label: 'Abgabetermin', type: 'date' })}
            {F({ k: 'number', label: 'Projektnummer' })}
            <Field label="Zuständig"><select value={p.owner_id || ''} onChange={(e) => patch({ owner_id: e.target.value ? Number(e.target.value) : null })}><option value="">niemand</option>{(team.data || []).filter((u) => u.active || u.id === p.owner_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
            <Field label="Status (setzt Emca automatisch)"><select value={p.status} onChange={(e) => (e.target.value === 'verloren' ? onLost() : patch({ status: e.target.value }))}>{PROJECT_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
          </div>
          {showHochbau && <div style={{ marginTop: 12 }}><Seg options={Object.entries(MODES).map(([k, v]) => ({ value: k, label: v.label }))} value={p.mode} onChange={(m) => patch({ mode: m })} /></div>}
        </div>
        <Notes p={p} reload={reload} />
      </div>
      <div className="stack">
        <div className="card stack">
          <h2>Dateien</h2>
          <div className="row"><span className="muted small">Ablegen als</span><select value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 'auto', flex: 1, maxWidth: 260 }}>{Object.entries(DOC_CATEGORIES).filter(([k]) => !['lv_original', 'angebot', 'anfrage', 'kalkulation', 'lieferschein', 'lieferfoto'].includes(k)).map(([k, v]) => <option key={k} value={k}>{k === 'plan' ? 'Plan (zum Ausmessen)' : v}</option>)}</select></div>
          <Dropzone camera multiple={cat !== 'plan'} onFiles={add} accept={cat === 'plan' ? '.pdf,.png,.jpg,.jpeg,.webp' : undefined} label={busy ? 'Wird gespeichert …' : 'Dateien hier ablegen oder antippen'} hint="Datenblätter, Fotos, Schriftverkehr, Pläne" />
          {p.plans.length > 0 && <div><h3>Pläne ausmessen</h3><div className="list">{p.plans.map((pl) => <div key={pl.id} className="row between"><Link to={`/plan/${pl.id}`}>{pl.name}</Link><Badge color={pl.status === 'analysiert' ? 'green' : 'gray'}>{pl.status}</Badge></div>)}</div></div>}
          {groups.length ? groups.map(([k, list]) => (
            <div key={k}>
              <h3>{DOC_CATEGORIES[k]}</h3>
              <div className="list">{list.map((d) => (
                <div key={d.id} className="row" style={{ flexWrap: 'nowrap' }}>
                  <div className="grow"><a href={docUrl(d.id)} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{d.filename}</a> {d.version > 1 && <Badge color="blue">Version {d.version}</Badge>}<div className="muted small">{fmtDateTime(d.created_at)} · {Math.ceil(d.size / 1024)} KB</div></div>
                  <a className="btn sm ghost" href={docUrl(d.id, false)} aria-label={`${d.filename} herunterladen`}><Icon name="download" size={16} /></a>
                  {!['lv_original', 'angebot', 'lieferantenangebot', 'lieferschein'].includes(d.category) && <button className="btn sm ghost" aria-label={`${d.filename} löschen`} onClick={async () => { if (await ask({ title: 'Datei löschen?', text: d.filename, ok: 'Löschen', danger: true })) { await run(() => api.del(`/documents/${d.id}`)); reload(); } }}><Icon name="trash" size={16} /></button>}
                </div>
              ))}</div>
            </div>
          )) : !p.plans.length && <Empty>Noch keine Dateien.</Empty>}
          {coverDocs.length > 0 && <Field label="Eigenes Deckblatt für dieses Angebot"><select value={p.cover_document_id || ''} onChange={(e) => patch({ cover_document_id: e.target.value ? Number(e.target.value) : null })}><option value="">Standard</option>{coverDocs.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}</select></Field>}
        </div>
        <Audit p={p} />
      </div>
    </div>
  );
}

function Notes({ p, reload }) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState('notiz');
  const [run, busy] = useAction();
  const ask = useAsk();
  return (
    <div className="card stack">
      <h2>Notizen</h2>
      <textarea rows={2} style={{ minHeight: 64 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Was wurde besprochen?" />
      {text.trim() && <div className="row between"><Seg options={[{ value: 'notiz', label: 'Notiz' }, { value: 'telefon', label: 'Telefonat' }, { value: 'mail', label: 'Mail' }]} value={kind} onChange={setKind} /><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => api.post(`/projects/${p.id}/notes`, { text, kind }), 'Notiz gespeichert')) { setText(''); reload(); } }}>Speichern</button></div>}
      {p.info && <div className="notetext">{p.info}</div>}
      {p.notes.length ? <div className="list">{p.notes.map((n) => (
        <div key={n.id}><div className="row between"><span className="muted small">{fmtDateTime(n.created_at)}{n.user_name ? ` · ${n.user_name}` : ''} {n.kind !== 'notiz' && <Badge color="blue">{n.kind === 'telefon' ? 'Telefonat' : 'Mail'}</Badge>}</span><button className="btn ghost sm" aria-label="Notiz löschen" onClick={async () => { if (await ask({ title: 'Notiz löschen?', ok: 'Löschen', danger: true })) { await run(() => api.del(`/notes/${n.id}`)); reload(); } }}><Icon name="trash" size={15} /></button></div><div className="notetext">{n.text}</div></div>
      ))}</div> : null}
    </div>
  );
}

const FIELD = { ek: 'EK', qty: 'Menge', unit: 'Einheit', markup_pct: 'Aufschlag %', markup_source: 'Aufschlagsquelle', supplier_id: 'Lieferant', discount_pct: 'Rabatt %', freight: 'Fracht', short_text: 'Kurztext', long_text: 'Langtext', group_name: 'Warengruppe', product_id: 'Produkt', pos_type: 'Art', vk_override: 'VK fix' };

function Audit({ p }) {
  const [open, setOpen] = useState(false);
  const audit = useLoad(open ? `/projects/${p.id}/audit` : null, [p.updated_at, open]);
  const describe = (a) => {
    const d = a.details || {};
    if (a.action === 'status') return `Status: ${statusLabel(d.from)} → ${statusLabel(d.to)}${d.auto ? ' (automatisch)' : ''}`;
    if (a.action === 'geändert' && d) return `Pos. ${d.oz || ''}: ${Object.entries(d).filter(([k]) => !['oz', 'price_source', 'price_date'].includes(k)).map(([k, v]) => `${FIELD[k] || k} ${v?.from ?? '–'} → ${v?.to ?? '–'}`).join(', ')}`;
    if (a.action === 'Massenänderung') return `${d.count} Positionen: ${(d.summary || []).map((s) => `${FIELD[s.field] || s.field} ${s.from ?? '–'} → ${s.to}`).join(', ')}`;
    if (d.markup_pct !== undefined) return `${a.action}: ${d.markup_pct} % (${d.changed} geändert${d.skipped ? `, ${d.skipped} manuelle unverändert` : ''})`;
    return `${a.action}${d.filename ? `: ${d.filename}` : ''}${d.oz ? ` (Pos. ${d.oz})` : ''}${d.number ? ` ${d.number}` : ''}`;
  };
  return (
    <details className="card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Verlauf: Wer hat wann was geändert?</summary>
      <div className="list" style={{ maxHeight: 420, overflow: 'auto', marginTop: 10 }}>{(audit.data || []).map((a) => (
        <div key={a.id}><div className="muted small">{fmtDateTime(a.ts)} · {a.user_name || 'System'}</div><div>{describe(a)}</div></div>
      ))}</div>
    </details>
  );
}
