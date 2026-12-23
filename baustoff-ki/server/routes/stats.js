// Auswertung: Trefferquote, Verlustgründe, welche Kunden lohnen. Grundlage ist je LV das letzte versendete Angebot.
import { Router } from 'express';
import { all } from '../db.js';
import { ownProjects, seesEk } from '../rights.js';
import { bad, todayIso } from '../util.js';
import { round } from '../../shared/format.js';

const r = Router();
const rate = (won, lost) => (won + lost ? Math.round((won / (won + lost)) * 100) : null);
r.get('/stats', (req, res) => {
  const from = req.query.from || '0000-01-01'; const to = req.query.to || todayIso();
  if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw bad('Ungültiger Zeitraum');
  const rows = all(`SELECT p.id, p.name, p.status, p.lost_reason, p.lost_note, p.customer_id, c.name customer_name, date(p.status_changed_at) decided, o.total_net net, o.margin_pct, date(o.sent_at) sent
    FROM projects p LEFT JOIN customers c ON c.id = p.customer_id JOIN offers o ON o.id = (SELECT x.id FROM offers x WHERE x.project_id = p.id AND x.status = 'versendet' ORDER BY x.version DESC LIMIT 1) WHERE ${ownProjects(req.user)}`);
  const within = (d) => d && d >= from && d <= to;
  const won = rows.filter((x) => x.status === 'auftrag' && within(x.decided));
  const lost = rows.filter((x) => x.status === 'verloren' && within(x.decided));
  const open = rows.filter((x) => !['auftrag', 'verloren'].includes(x.status));
  const sum = (l) => round(l.reduce((n, x) => n + (x.net || 0), 0));
  const ek = seesEk(req.user);
  const db = (l) => (ek ? round(l.reduce((n, x) => n + ((x.net || 0) * (x.margin_pct || 0)) / 100, 0)) : undefined);
  const group = (list, key) => list.reduce((m, x) => { const k = key(x); (m[k] ||= []).push(x); return m; }, {});
  const months = [...won.map((x) => ({ ...x, w: 1 })), ...lost.map((x) => ({ ...x, w: 0 }))];
  const customers = Object.entries(group([...won, ...lost, ...open.filter((x) => within(x.sent))], (x) => x.customer_id ?? 0)).map(([id, l]) => {
    const w = l.filter((x) => x.status === 'auftrag'); const v = l.filter((x) => x.status === 'verloren');
    return { id: Number(id) || null, name: l[0].customer_name || 'ohne Kunde', offers: l.length, won: w.length, lost: v.length, rate: rate(w.length, v.length), revenue: sum(w), profit: db(w) };
  }).sort((a, b) => b.revenue - a.revenue || b.offers - a.offers);
  res.json({
    sent: { n: rows.filter((x) => within(x.sent)).length, value: sum(rows.filter((x) => within(x.sent))) }, open: { n: open.length, value: sum(open) },
    won: { n: won.length, value: sum(won), profit: db(won) }, lost: { n: lost.length, value: sum(lost) }, rate: rate(won.length, lost.length), rate_value: rate(sum(won), sum(lost)),
    reasons: Object.entries(group(lost, (x) => x.lost_reason || 'offen')).map(([id, l]) => ({ id, n: l.length, value: sum(l) })).sort((a, b) => b.n - a.n || b.value - a.value),
    missing: lost.filter((x) => !x.lost_reason).map((x) => ({ id: x.id, name: x.name, customer_name: x.customer_name, net: x.net })).slice(0, 20),
    months: Object.entries(group(months, (x) => x.decided.slice(0, 7))).sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([month, l]) => ({ month, won: l.filter((x) => x.w).length, lost: l.filter((x) => !x.w).length, revenue: sum(l.filter((x) => x.w)) })),
    customers: customers.slice(0, 100),
  });
});
export default r;
