// Ersatz für neue Tabs, Downloads und das Teilen-Menü: Dokumente werden in der App angezeigt,
// Speichern läuft über die Claude-App (auf dem iPhone öffnet sich dabei das Teilen-Menü).
import { leere } from './speicher.js';

const endung = (n) => n.split('.').pop().toLowerCase();
async function speichern(blob, name) {
  const dl = await globalThis.claude?.use?.('downloads');
  if (!dl) throw new Error('Speichern ist in dieser Ansicht nicht möglich');
  try { await dl.save({ filename: name, data: blob }); } catch (e) {
    if (e.code === 'declined') { const x = new Error('Abgebrochen'); x.name = 'AbortError'; throw x; }
    throw new Error(e.code === 'rejected_extension' || e.code === 'extension_not_enabled' ? `.${endung(name)}-Dateien lassen sich in der Testversion nicht speichern` : `Speichern nicht möglich (${e.code || e.message})`);
  }
}
const dateiname = (r) => decodeURIComponent((r.headers.get('content-disposition') || '').match(/filename\*=UTF-8''([^;]+)/)?.[1] || 'Dokument');

export function installiereAnzeige(pdfjs) {
  globalThis.emcaTest = { speichern, beispielLv: async () => { const fs = (await import('./ersatz/fs.js')).default; return new File([fs.readFileSync('/app/samples/Beispiel-LV_Aussenanlagen.pdf')], 'Beispiel-LV_Aussenanlagen.pdf', { type: 'application/pdf' }); }, zuruecksetzen: async () => { await leere(); try { localStorage.clear(); sessionStorage.clear(); } catch { /* */ } location.reload(); } };
  const def = (k, v) => { try { Object.defineProperty(navigator, k, { value: v, configurable: true }); } catch { /* */ } };
  def('canShare', () => Boolean(globalThis.claude?.use));
  def('share', ({ files }) => speichern(files[0], files[0].name));

  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="/api/"]');
    if (!a) return;
    e.preventDefault();
    zeige(a.getAttribute('href')).catch((x) => console.error(x));
  }, true);

  async function zeige(url) {
    const box = document.createElement('div');
    box.className = 'modal-bg dokument';
    box.innerHTML = '<div class="modal wide" role="dialog" aria-modal="true"><div class="mh"><h2 class="grow" style="overflow-wrap:anywhere;font-size:17px">Lade …</h2><button class="btn sm" data-s>Speichern</button><button class="btn sm primary" data-z>Schließen</button></div><div class="mb" style="overflow:auto;-webkit-overflow-scrolling:touch"></div></div>';
    document.body.append(box);
    const [titel, inhalt, sp] = [box.querySelector('h2'), box.querySelector('.mb'), box.querySelector('[data-s]')];
    const zu = () => { box.remove(); removeEventListener('keydown', taste, true); };
    const taste = (e) => { if (e.key === 'Escape') { e.stopPropagation(); zu(); } };
    addEventListener('keydown', taste, true);
    box.querySelector('[data-z]').onclick = zu;
    const melde = (t) => { const p = document.createElement('div'); p.className = 'callout'; p.textContent = t; inhalt.prepend(p); };
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error((await r.json()).error);
      const name = dateiname(r); const typ = r.headers.get('content-type') || ''; const blob = await r.blob();
      titel.textContent = name;
      sp.onclick = () => speichern(blob, name).catch((x) => { if (x.name !== 'AbortError') melde(x.message); });
      if (/pdf$/.test(typ) || endung(name) === 'pdf') {
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
        for (let n = 1; n <= doc.numPages && box.isConnected; n++) {
          const s = await doc.getPage(n); const vp = s.getViewport({ scale: Math.min(2, (inhalt.clientWidth * 2) / s.getViewport({ scale: 1 }).width) });
          const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.cssText = 'width:100%;display:block;margin:0 0 12px;background:#fff;border:1px solid var(--line);border-radius:8px';
          inhalt.append(c); await s.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        }
      } else if (/^image\//.test(typ) || /^(png|jpe?g|webp|gif)$/.test(endung(name))) {
        const i = new Image(); i.style.cssText = 'width:100%'; i.alt = name; i.src = URL.createObjectURL(blob); inhalt.append(i);
      } else if (/^(txt|csv|xml|x8\d)$/.test(endung(name))) {
        const p = document.createElement('pre'); p.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px'; p.textContent = (await blob.text()).slice(0, 50000); inhalt.append(p);
      } else melde('Für diesen Dateityp gibt es keine Vorschau. Mit „Speichern“ können Sie die Datei öffnen.');
    } catch (x) { titel.textContent = 'Dokument'; melde(x.message); }
  }
}
