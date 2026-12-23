// Testversion: dieselbe Oberfläche UND dieselbe Server-Logik, komplett im Browser (ohne Server).
// Node-Bausteine werden durch kleine Browser-Ersatzmodule in ./ersatz ausgetauscht.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

const APP = path.resolve(import.meta.dirname, '..');
const e = (f) => path.join(import.meta.dirname, 'ersatz', f);
const nm = (f) => path.join(APP, 'node_modules', f);
const exact = (name, file) => ({ find: new RegExp(`^${name}$`), replacement: file });

const anpassen = {
  name: 'emca-testversion', enforce: 'pre',
  transform(code, id) {
    const rel = path.relative(APP, id.split('?')[0]);
    if (/^(server|scripts)\//.test(rel)) return { code: code.replaceAll('import.meta.dirname', JSON.stringify(`/app/${path.dirname(rel)}`)).replaceAll('import.meta.filename', JSON.stringify(`/app/${rel}`)).replaceAll('import.meta.url', '"/"'), map: null };
    if (/^client\/src\//.test(rel)) return { code: code.replaceAll('"/icon.svg"', '"./icon.svg"').replaceAll('url(/img/', 'url(./img/'), map: null };
    return null;
  },
  closeBundle() {
    const out = path.join(APP, 'dist-test');
    fs.cpSync(path.join(APP, 'client/public/img'), path.join(out, 'img'), { recursive: true });
    fs.rmSync(path.join(out, 'img/login-hero.jpg'), { force: true });
    fs.copyFileSync(path.join(APP, 'client/public/icon.svg'), path.join(out, 'icon.svg'));
  },
};

export default defineConfig({
  root: import.meta.dirname, base: './', publicDir: false,
  plugins: [anpassen, react()],
  define: { 'import.meta.env.VITE_TESTVERSION': '"1"', 'process.env': '({})', 'process.argv': '([])' },
  resolve: { alias: [
    exact('node:sqlite', e('sqlite.js')), exact('node:fs', e('fs.js')), exact('node:path', e('path.js')), exact('node:crypto', e('crypto.js')),
    exact('node:os', e('os.js')), exact('node:module', e('module.js')), exact('express', e('express.js')), exact('multer', e('multer.js')),
    exact('node:async_hooks', e('async_hooks.js')), exact('web-push', e('versand.js')), exact('nodemailer', e('versand.js')),
    exact('mammoth', e('mammoth.js')), exact('@anthropic-ai/sdk', e('ki.js')),
    exact('pdfkit', nm('pdfkit/js/pdfkit.standalone.js')), exact('exceljs', nm('exceljs/dist/exceljs.min.js')),
    exact('pdfjs-dist/build/pdf.worker.min.mjs\\?url', e('pdfworker-url.js')), exact('pdfjs-dist', nm('pdfjs-dist/legacy/build/pdf.mjs')),
    exact('buffer', nm('buffer/index.js')),
  ] },
  build: { outDir: path.join(APP, 'dist-test'), emptyOutDir: true, chunkSizeWarningLimit: 9000, modulePreload: false, target: 'es2022',
    // feste Dateinamen, damit eine neue Fassung die alten Dateien ersetzt
    rollupOptions: { output: { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } } },
});
