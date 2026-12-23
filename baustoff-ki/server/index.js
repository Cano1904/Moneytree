// Einstiegspunkt: REST-API + Auslieferung des gebauten Frontends
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import projects from './routes/projects.js';
import lv from './routes/lv.js';
import suppliers from './routes/suppliers.js';
import offers from './routes/offers.js';
import misc from './routes/misc.js';
import { HttpError, lanAddresses } from './util.js';
import portalStaff from './routes/portalStaff.js';
import tenders, { publicTenders } from './routes/tenders.js';
import field from './routes/field.js';
import portal, { publicBids } from './routes/portal.js';
import orders from './routes/orders.js';
import priceLists from './routes/priceLists.js';
import stats from './routes/stats.js';
import account from './routes/account.js';
import betriebe, { activeSlugs, chooseBetrieb, openBetrieb } from './betriebe.js';
import { guard } from './rights.js';
import { startReminders } from './services/notify.js';
import { authRouter, loadUser, requireAuth, requireStaff } from './auth.js';

export const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1)); // Anzahl vorgeschalteter Proxys (HTTPS-Erkennung, Client-IP)
app.disable('x-powered-by');
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' }); next(); });
app.get('/api/health', (req, res) => res.json({ ok: true })); // für Hosting-Plattformen
app.use(express.json({ limit: '10mb' }));
app.get(['/b/:slug', '/b/:slug/*rest'], openBetrieb);
app.use(chooseBetrieb);
app.use(loadUser);
app.use('/api', authRouter);
app.use('/api', publicTenders); // Auftragsbörse, ohne Anmeldung lesbar
app.use('/api', publicBids); // Händler geben Preise über einen geheimen Link ab, ohne Konto
app.use('/api', account); // Meldungen und Mitteilungen aufs Handy, für Mitarbeiter und Kunden
app.use('/api/portal', requireAuth, portal); // Kundenbereich
app.use('/api', requireAuth, requireStaff, guard, projects, lv, suppliers, offers, orders, priceLists, stats, portalStaff, tenders, field, betriebe, misc);
app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannter API-Endpunkt' }));

const dist = path.resolve(import.meta.dirname, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Fehler sauber an den Client melden (keine Stacktraces)
app.use((err, req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE' ? 413 : err.type === 'entity.parse.failed' ? 400 : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? `Interner Fehler: ${err.message}` : err.message });
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  startReminders(activeSlugs);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`Emca läuft auf http://localhost:${port}`);
    for (const ip of lanAddresses()) console.log(`  im WLAN (z. B. iPhone): http://${ip}:${port}`);
  });
}
