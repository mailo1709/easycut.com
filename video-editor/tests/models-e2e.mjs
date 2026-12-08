// Bild-KI (CLIP): im Download-Center laden → muss im Datei-Speicher (OPFS) landen, nicht im Browser-Cache
// (Safari bricht dort bei großen Dateien ab). Danach mit gesperrtem Internet echte Bilder analysieren.
// Aufruf: CLIP_DIR=<Ordner mit config.json, onnx/model_quantized.onnx …> node tests/models-e2e.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('./out/', import.meta.url));
mkdirSync(out, { recursive: true });
const MODEL_DIR = process.env.CLIP_DIR;
if (!MODEL_DIR || !existsSync(MODEL_DIR + '/config.json')) { console.log('CLIP_DIR fehlt – Test übersprungen'); process.exit(0); }
const PORT = 4183, BASE = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root });
await new Promise((r) => setTimeout(r, 3000));
let failed = false;
const ok = (s) => console.log('  ✓', s);
const fail = (s) => { console.log('  ✗', s); failed = true; };
// Modelldateien über einen kleinen lokalen Server (Playwright kann 1,2 GB nicht am Stück durchreichen)
const files = createServer((req, res) => {
  const p = `${MODEL_DIR}/${decodeURIComponent(req.url.slice(1))}`;
  if (!existsSync(p)) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end(); }
  res.writeHead(200, { 'access-control-allow-origin': '*', 'content-length': statSync(p).size });
  createReadStream(p).pipe(res);
}).listen(4184);
// Echtes Profil auf der Festplatte: ein flüchtiger Kontext hat zu wenig Speicher für 1,2 GB
const profileDir = mkdtempSync(join(tmpdir(), 'seacut-clip-'));
const ctx = await chromium.launchPersistentContext(profileDir, { viewport: { width: 1366, height: 1024 }, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'block', args: ['--enable-unsafe-swiftshader'] });
const browser = ctx;
let hfHits = 0, blockExternal = false;
const external = [];
const isOwn = (u) => u.startsWith(BASE) || u.startsWith('http://localhost:4184/');
await ctx.route('https://huggingface.co/**', (route) => {
  if (blockExternal) return route.abort('internetdisconnected');
  hfHits++;
  const f = new URL(route.request().url()).pathname.split('/resolve/main/')[1];
  const p = `${MODEL_DIR}/${f}`;
  if (!existsSync(p)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 302, headers: { location: `http://localhost:4184/${f}`, 'access-control-allow-origin': '*' } });
});
// OPFS_HANG=1: Datei-Speicher antwortet beim Schreiben nie (wie auf manchen iPads) → Ausweichspeicher muss greifen
const HANG = process.env.OPFS_HANG === '1';
if (HANG) await ctx.route(`${BASE}assets/opfs.worker*`, async (route) => {
  const real = await (await route.fetch()).text();
  route.fulfill({ contentType: 'text/javascript', body: real + `\nconst __real = self.onmessage; self.onmessage = (e) => { if (e.data.op === 'open' || e.data.op === 'write') return; return __real(e); };` });
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('request', (r) => { const u = r.url(); if (!isOwn(u) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u); });
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => console.log('   [pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('   [console]', m.text().slice(0, 300)); });
try {
  console.log('▶ Bild-KI im Download-Center laden');
  await page.goto(BASE);
  await page.click('[data-testid=open-downloads-home]');
  await page.locator('[data-testid=clip-section]').scrollIntoViewIfNeeded();
  await page.click('[data-testid=clip-download]');
  await page.waitForFunction(() => /✓ geladen/.test(document.querySelector('[data-testid=clip-status]')?.textContent || '') || /Download[^\n]*(error|Fehler|HTTP)/i.test(document.body.innerText), null, { timeout: 300000 });
  const st = await page.locator('[data-testid=clip-status]').innerText();
  /geladen/.test(st) ? ok(`Bild-KI geladen (${hfHits} Dateien): ${st}`) : fail('Download: ' + (await page.locator('body').innerText()).slice(0, 300));
  const where = await page.evaluate(async () => {
    let opfs = 0; try { let d = await navigator.storage.getDirectory(); for (const p of ['models', 'Xenova', 'clip-vit-base-patch32', 'resolve', 'main', 'onnx']) d = await d.getDirectoryHandle(p); opfs = (await (await d.getFileHandle('model_quantized.onnx')).getFile()).size; } catch {}
    let cached = 0; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/clip-vit/.test(r.url)) cached++;
    const idb = await new Promise((res) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { let n = 0; const c = q.result.transaction('blobs').objectStore('blobs').openCursor(IDBKeyRange.bound('models/', 'models/\uffff')); c.onsuccess = () => { const r = c.result; if (!r) return res(n); if (/model_quantized\.onnx#/.test(r.key)) n += r.value.blob.size; r.continue(); }; }; q.onerror = () => res(-1); });
    return { opfs, cached, idb };
  });
  if (HANG) where.idb > 100e6 && where.cached === 0 && where.opfs === 0 ? ok(`Datei-Speicher hängt → Ausweichspeicher (App-Datenbank): ${(where.idb / 1e6).toFixed(0)} MB`) : fail('Speicherort ' + JSON.stringify(where));
  else where.opfs > 100e6 && where.cached === 0 ? ok(`im Datei-Speicher: ${(where.opfs / 1e6).toFixed(0)} MB, nichts im Browser-Cache`) : fail('Speicherort ' + JSON.stringify(where));
  await page.locator('[data-testid=device-check-run]').scrollIntoViewIfNeeded();
  await page.click('[data-testid=device-check-run]');
  await page.waitForSelector('[data-testid=device-check-rows]', { timeout: 30000 });
  const lvl = await page.getAttribute('[data-testid=dc-store]', 'data-level');
  const nRows = await page.locator('[data-testid=device-check-rows] li').count();
  lvl === (HANG ? 'warn' : 'ok') && nRows >= 6 ? ok(`Geräte-Check: ${nRows} Punkte, Datei-Speicher „${(await page.locator('[data-testid=dc-store]').innerText()).trim()}“`) : fail('Geräte-Check ' + lvl + ' ' + nRows);
  await page.click('.fixed.inset-0 button[aria-label=Schließen]');

  console.log('▶ Internet gesperrt – Bilder mit der Bild-KI analysieren');
  await page.click('[data-testid=manage-library]');
  await page.click('[data-testid=dc-tab-create]');
  await page.click('[data-testid=demo-pack]');
  await page.waitForFunction(() => document.body.innerText.includes('Demo-Paket installiert'), null, { timeout: 60000 });
  await page.click('.fixed.inset-0 button[aria-label=Schließen]');
  blockExternal = true;
  const before = external.length;
  await page.click('[data-testid=new-project]');
  await page.click('[data-testid=np-create]');
  await page.waitForSelector('[data-testid=preview-canvas]');
  await page.click('[data-testid=main-ki]');
  await page.click('[data-testid=ki-tab-finder]');
  await page.waitForSelector('[data-testid=finder-index]', { timeout: 20000 });
  await page.click('[data-testid=finder-index]');
  await page.waitForFunction(() => { const t = document.querySelector('[data-testid=finder-status]')?.textContent || ''; const m = /(\d+) von (\d+)/.exec(t); return m && +m[1] > 0 && m[1] === m[2]; }, null, { timeout: 600000 });
  ok('Analyse mit dem Modell aus dem Datei-Speicher: ' + (await page.locator('[data-testid=finder-status]').innerText()).split('\n')[0]);
  external.length === before ? ok('keine Internet-Anfrage beim Analysieren') : fail('extern: ' + external.slice(before).join(', '));

  console.log('▶ Löschen');
  await page.click('[data-testid=main-ki]').catch(() => {});
  await page.goto(BASE);
  await page.click('[data-testid=open-downloads-home]');
  await page.locator('[data-testid=clip-section]').scrollIntoViewIfNeeded();
  await page.locator('[data-testid=clip-section] button:has-text("Löschen")').click();
  await page.waitForFunction(() => /nicht geladen/.test(document.querySelector('[data-testid=clip-status]')?.textContent || ''), null, { timeout: 40000 }).then(() => ok('Löschen: wieder „nicht geladen“')).catch(() => fail('Löschen'));
} catch (e) { fail(String(e).slice(0, 500)); await page.screenshot({ path: out + 'clip-fail.png' }).catch(() => {}); }
await browser.close();
rmSync(profileDir, { recursive: true, force: true });
server.kill(); files.close();
console.log(failed ? 'FEHLGESCHLAGEN' : 'ALLES OK');
process.exit(failed ? 1 : 0);
