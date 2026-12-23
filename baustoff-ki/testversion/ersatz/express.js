// Kleiner Express-Ersatz: genau der Umfang, den die Server-Routen nutzen
const muster = (p, ende) => {
  if (p instanceof RegExp) return { re: p, keys: [] };
  if (Array.isArray(p)) return muster(p[0], ende);
  const keys = [];
  const src = p === '/' && !ende ? '' : p.replace(/[.]/g, '\\.').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp(`^${src}${ende ? '/?$' : '(?=/|$)'}`), keys };
};
export function Router() {
  const stapel = [];
  const r = (req, res, out) => {
    let i = 0;
    const next = (err) => {
      const s = stapel[i++];
      if (!s) return out(err);
      const m = s.re ? s.re.exec(req.path) : [''];
      if (!m || (s.method && s.method !== req.method) || Boolean(err) !== (s.fn.length === 4)) return next(err);
      const alt = req.path; const altP = req.params;
      if (s.method) req.params = Object.fromEntries(s.keys.map((k, n) => [k, decodeURIComponent(m[n + 1])]));
      else req.path = alt.slice(m[0].length) || '/';
      let fertig = false;
      const weiter = (e) => { if (fertig) return; fertig = true; req.path = alt; req.params = altP; next(e); };
      try { const x = err ? s.fn(err, req, res, weiter) : s.fn(req, res, weiter); if (x?.then) x.then(null, weiter); } catch (e) { weiter(e); }
    };
    next();
  };
  r.use = (p, ...f) => { const pfad = typeof p === 'string'; const m = pfad ? muster(p, false) : {}; for (const fn of pfad ? f : [p, ...f]) stapel.push({ ...m, fn }); return r; };
  for (const v of ['get', 'post', 'put', 'patch', 'delete']) r[v] = (p, ...f) => { for (const fn of f) stapel.push({ ...muster(p, true), method: v.toUpperCase(), fn }); return r; };
  return r;
}
export default function express() { const a = Router(); a.set = () => a; a.disable = () => a; a.listen = () => {}; return a; }
express.json = () => (_req, _res, next) => next(); // Anfrage kommt schon zerlegt aus netz.js
express.static = () => (_req, _res, next) => next();
