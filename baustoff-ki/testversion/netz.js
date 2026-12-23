// Leitet fetch('/api/…') an die Server-Logik im Browser um
// Jede Rolle hat eine eigene Sitzung, damit man zwischen Büro, Außendienst und Kunde wechseln kann
let rolle = 'buero'; let keks = ''; const kekse = {};
const ort = () => `emca-test-sitzung${rolle === 'buero' ? '' : `-${rolle}`}`;
export const setzeRolle = (r) => { rolle = r; try { keks = localStorage.getItem(ort()) || kekse[ort()] || ''; } catch { keks = kekse[ort()] || ''; } };
setzeRolle('buero');
const merke = (v) => { keks = v; kekse[ort()] = v; try { localStorage.setItem(ort(), v); } catch { /* */ } };

export function installiereNetz(app) {
  const original = globalThis.fetch.bind(globalThis);
  const ruf = async (url, o = {}) => {
    const u = new URL(url, 'http://emca.test');
    const kopf = Object.fromEntries(Object.entries(o.headers instanceof Headers ? Object.fromEntries(o.headers) : o.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    kopf.cookie = keks;
    const req = {
      method: (o.method || 'GET').toUpperCase(), path: u.pathname, url: u.pathname + u.search, query: Object.fromEntries(u.searchParams), params: {}, headers: kopf,
      get: (h) => kopf[h.toLowerCase()], ip: 'test', secure: true, protocol: 'https',
      form: o.body instanceof FormData ? o.body : null, body: typeof o.body === 'string' ? JSON.parse(o.body) : undefined,
    };
    return new Promise((ok) => {
      const h = new Headers(); let status = 200;
      const ende = (b) => ok(new Response(status === 204 ? null : b, { status, headers: h }));
      const res = {
        status: (s) => { status = s; return res; },
        set: (k, v) => { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) h.set(a, b); else h.set(k, v); return res; },
        setHeader: (k, v) => { if (k === 'Set-Cookie') merke(v.split(';')[0]); else h.set(k, v); },
        json: (d) => { h.set('Content-Type', 'application/json'); ende(JSON.stringify(d ?? null)); },
        send: (b) => ende(typeof b === 'string' ? b : new Uint8Array(b)), end: (b) => ende(b ?? null),
      };
      app(req, res, (e) => { status = e ? 500 : 404; res.json({ error: e ? e.message : 'Nicht gefunden' }); });
    });
  };
  globalThis.fetch = (input, o) => {
    const url = typeof input === 'string' ? input : input.url || String(input);
    return new URL(url, location.href).pathname.startsWith('/api/') ? ruf(new URL(url, location.href).pathname + new URL(url, location.href).search, o) : original(input, o);
  };
  return ruf;
}
