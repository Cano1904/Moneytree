const norm = (p) => { const abs = p.startsWith('/'); const o = []; for (const t of p.split('/')) { if (!t || t === '.') continue; if (t === '..') o.pop(); else o.push(t); } return (abs ? '/' : '') + o.join('/'); };
const join = (...a) => norm(a.filter(Boolean).join('/'));
const resolve = (...a) => { let r = ''; for (const x of a) r = x.startsWith('/') ? x : `${r}/${x}`; return norm(r.startsWith('/') ? r : `/app/${r}`); };
const basename = (p, ext) => { const b = p.split('/').pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; };
const extname = (p) => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
const relative = (von, zu) => (zu.startsWith(`${von}/`) ? zu.slice(von.length + 1) : zu);
export default { join, resolve, basename, extname, relative, dirname: (p) => p.split('/').slice(0, -1).join('/') || '/' };
