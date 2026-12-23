// Rechte je Mitarbeiter: „sieht nur eigene Kunden und LVs“ und „sieht keine Einkaufspreise“. Administratoren sehen immer alles.
import { all, get } from './db.js';
import { HttpError, notFound } from './util.js';

export const ownOnly = (u) => Boolean(u?.own_only) && u.role !== 'admin';
export const seesEk = (u) => u?.role === 'admin' || u?.see_ek !== 0;

/** SQL-Bedingung für Projekte (Alias p): eigenes Projekt, eigener Kunde oder aus einer eigenen Übergabe entstanden. */
export function ownProjects(u, p = 'p') {
  if (!ownOnly(u)) return '1=1';
  const me = Number(u.id);
  return `(${p}.owner_id = ${me} OR ${p}.created_by = ${me} OR EXISTS (SELECT 1 FROM customers oc WHERE oc.id = ${p}.customer_id AND oc.owner_id = ${me}) OR EXISTS (SELECT 1 FROM field_notes fn WHERE fn.project_id = ${p}.id AND fn.user_id = ${me}))`;
}
export const ownCustomers = (u, c = 'c') => (ownOnly(u) ? `(${c}.owner_id = ${Number(u.id)} OR EXISTS (SELECT 1 FROM projects op WHERE op.customer_id = ${c}.id AND ${ownProjects(u, 'op')}))` : '1=1');
export const ownNotes = (u, n = 'n') => (ownOnly(u) ? `(${n}.user_id = ${Number(u.id)} OR ${n}.assignee_id = ${Number(u.id)})` : '1=1');
export const canProject = (u, id) => !ownOnly(u) || Boolean(get(`SELECT p.id FROM projects p WHERE p.id = ? AND ${ownProjects(u)}`, id));
const canCustomer = (u, id) => !ownOnly(u) || Boolean(get(`SELECT c.id FROM customers c WHERE c.id = ? AND ${ownCustomers(u)}`, id));

const byRow = (sql) => (u, id) => { const x = get(sql, id); return !x || canProject(u, x.p); };
const RULES = {
  projects: canProject, customers: canCustomer,
  lvs: byRow('SELECT project_id p FROM lvs WHERE id = ?'), positions: byRow('SELECT l.project_id p FROM lv_positions x JOIN lvs l ON l.id = x.lv_id WHERE x.id = ?'),
  requests: byRow('SELECT project_id p FROM supplier_requests WHERE id = ?'), offers: byRow('SELECT project_id p FROM offers WHERE id = ?'),
  followups: byRow('SELECT project_id p FROM followups WHERE id = ?'), plans: byRow('SELECT project_id p FROM plans WHERE id = ?'),
  quotes: byRow('SELECT project_id p FROM supplier_quotes WHERE id = ?'), notes: byRow('SELECT project_id p FROM notes WHERE id = ?'),
  orders: byRow('SELECT project_id p FROM orders WHERE id = ?'),
  'delivery-items': byRow('SELECT o.project_id p FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id JOIN orders o ON o.id = d.order_id WHERE i.id = ?'),
  'field-notes': (u, id) => { const n = get('SELECT * FROM field_notes WHERE id = ?', id); return !n || n.user_id === u.id || n.assignee_id === u.id || (n.project_id && canProject(u, n.project_id)); },
  documents: (u, id) => {
    const d = get('SELECT project_id, category, created_by FROM documents WHERE id = ?', id);
    if (!d || d.category === 'deckblatt' || d.created_by === u.id) return true;
    if (d.project_id) return canProject(u, d.project_id);
    return Boolean(get(`SELECT n.id FROM field_note_files f JOIN field_notes n ON n.id = f.note_id WHERE f.document_id = ? AND ${ownNotes(u)}`, id));
  },
};

// Ohne Einkaufspreise ist nur erlaubt, was hier steht – Neues ist damit automatisch gesperrt
const NO_EK = [
  /^GET \/(dashboard|settings|users|suppliers|products|knowledge|followups|plans|orders|field-notes|field-counts|customers|projects|search|mobile-info|stats|ai\/status)$/,
  /^GET \/(customers|projects|lvs|plans|orders|products)\/\d+$/, /^GET \/projects\/\d+\/(orders|portal)$/, /^GET \/lvs\/\d+\/export\/(pdf|xlsx|overlay|gaeb)$/, /^GET \/documents\/\d+\/download$/,
  /^(POST|PATCH) \/(customers|projects)(\/\d+)?$/, /^POST \/customers\/\d+\/invite$/, /^POST \/projects\/\d+\/(notes|documents|lvs|lvs\/upload|followups|plans|portal\/messages|portal\/seen)$/, /^DELETE \/(notes|documents|followups)\/\d+$/, /^PATCH \/(documents|followups|plans|users)\/\d+$/,
  /^POST \/orders\/\d+\/(deliveries|status)$/, /^(GET|POST|PATCH|DELETE) \/field-notes(\/\d+(\/(messages|seen|project))?)?$/, /^POST \/plans\/\d+\/analyze$/, /^POST \/knowledge\/ask$/,
  /^(GET|POST) \/tenders\b/,
];
const HIDDEN = new Set(['ek', 'discount_pct', 'freight', 'markup_pct', 'markup_source', 'global_markup', 'default_markup', 'min_margin', 'minMargin', 'einstand', 'ek_total', 'db', 'db_total', 'margin_pct', 'below_min', 'belowMin', 'price_source', 'price_date', 'quote_item_id', 'quotes', 'openRequests', 'price', 'mail_subject', 'mail_body', 'portal_prices']);
function scrub(x) {
  if (Array.isArray(x)) return x.map(scrub);
  if (!x || typeof x !== 'object') return x;
  if (x.id === 'marge' || x.id === 'preis') return { id: 'kalkuliert', label: 'kalkuliert', color: 'green' };
  const o = {};
  for (const [k, v] of Object.entries(x)) if (!HIDDEN.has(k)) o[k] = scrub(v);
  return o;
}
const SECRET_DOCS = ['lieferantenangebot', 'kalkulation', 'anfrage'];

/** Prüft jede Anfrage im Arbeitsbereich, bevor sie eine Route erreicht. */
export function guard(req, res, next) {
  const u = req.user;
  if (!ownOnly(u) && seesEk(u)) return next();
  let path;
  try { path = decodeURIComponent(req.path).toLowerCase().replace(/\/+$/, ''); } catch { return next(notFound('Seite')); }
  const [, area, id] = path.split('/');
  if (ownOnly(u)) {
    const rule = Object.hasOwn(RULES, area) && RULES[area];
    if (rule && id !== undefined && (!/^\d+$/.test(id) || !rule(u, Number(id)))) return next(notFound('Eintrag'));
    const b = req.body || {};
    if ((b.project_id && !canProject(u, b.project_id)) || (b.customer_id && !canCustomer(u, b.customer_id))) return next(notFound('Eintrag'));
  }
  if (!seesEk(u)) {
    if (!NO_EK.some((re) => re.test(`${req.method} ${path}`))) return next(new HttpError(403, 'Dafür fehlt Ihnen das Recht „Einkaufspreise sehen“'));
    if (area === 'documents' && SECRET_DOCS.includes(get('SELECT category c FROM documents WHERE id = ?', id)?.c)) return next(new HttpError(403, 'Dafür fehlt Ihnen das Recht „Einkaufspreise sehen“'));
    const json = res.json.bind(res);
    res.json = (d) => json(area === 'projects' && d?.documents ? scrub({ ...d, documents: d.documents.filter((x) => !SECRET_DOCS.includes(x.category)) }) : scrub(d));
  }
  return next();
}
/** Zeilen mit project_id auf eigene Projekte beschränken (für Listen aus mehreren Quellen). */
export function onlyOwn(u, rows, key = 'project_id') {
  if (!ownOnly(u)) return rows;
  const own = new Set(all(`SELECT p.id FROM projects p WHERE ${ownProjects(u)}`).map((p) => p.id));
  return rows.filter((x) => own.has(x[key]));
}
