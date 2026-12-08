// Lokale Sprach-KI: Modell über (nachgebildeten) Huggingface-Server laden, dann mit gesperrtem Internet
// echte Texte erzeugen (Posting-Planer + Skript aus einer Idee). iPad-Format.
// Aufruf: LLM_DIR=<Ordner mit config.json, onnx/model_q4f16.onnx …> node tests/llm-e2e.mjs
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
const MODEL_DIR = process.env.LLM_DIR;
if (!MODEL_DIR || !existsSync(MODEL_DIR + '/config.json')) { console.log('LLM_DIR fehlt – Test übersprungen'); process.exit(0); }
const PORT = 4181, BASE = `http://localhost:${PORT}/`;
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
}).listen(4182);
// Echtes Profil auf der Festplatte: ein flüchtiger Kontext hat zu wenig Speicher für 1,2 GB
const profileDir = mkdtempSync(join(tmpdir(), 'seacut-llm-'));
const ctx = await chromium.launchPersistentContext(profileDir, { viewport: { width: 1366, height: 1024 }, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'block', args: ['--enable-unsafe-swiftshader'] });
const browser = ctx;
let hfHits = 0, blockExternal = false;
const external = [];
const isOwn = (u) => u.startsWith(BASE) || u.startsWith('http://localhost:4182/');
await ctx.route('https://huggingface.co/**', (route) => {
  if (blockExternal) return route.abort('internetdisconnected');
  hfHits++;
  const f = new URL(route.request().url()).pathname.split('/resolve/main/')[1];
  const p = `${MODEL_DIR}/${f}`;
  if (!existsSync(p)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 302, headers: { location: `http://localhost:4182/${f}`, 'access-control-allow-origin': '*' } });
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('request', (r) => { const u = r.url(); if (!isOwn(u) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u); });
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => console.log('   [pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('   [console]', m.text().slice(0, 300)); });
try {
  console.log('▶ Ohne Modell: ehrlicher Hinweis statt Fake-Text');
  await page.goto(BASE);
  await page.click('[data-testid=home-planner]');
  await page.click('[data-testid=post-new]');
  await page.click('[data-testid=post-ai]');
  await page.waitForSelector('text=Erst die Sprach-KI laden', { timeout: 5000 }).then(() => ok('Hinweis „Erst die Sprach-KI laden“')).catch(() => fail('kein Hinweis'));
  (await page.locator('[data-testid=post-ai-box]').count()) === 0 ? ok('kein Entwurf ohne Modell') : fail('Entwurf ohne Modell');
  await page.goto(BASE);

  console.log('▶ Modell im Download-Center laden');
  await page.click('[data-testid=open-downloads-home]');
  await page.locator('[data-testid=llm-section]').scrollIntoViewIfNeeded();
  await page.click('[data-testid=llm-download]');
  await page.waitForFunction(() => /✓ geladen/.test(document.querySelector('[data-testid=llm-status]')?.textContent || '') || /Sprach-KI-Download/.test(document.body.innerText), null, { timeout: 300000 });
  const dlErr = /Sprach-KI-Download[^\n]*/.exec(await page.locator('body').innerText());
  if (dlErr) throw new Error(dlErr[0]);
  ok(`Modell geladen (${hfHits} Dateien): ${await page.locator('[data-testid=llm-status]').innerText()}`);
  const where = await page.evaluate(async () => {
    let opfs = 0; try { let d = await navigator.storage.getDirectory(); for (const p of ['models', 'onnx-community', 'Qwen2.5-1.5B-Instruct', 'resolve', 'main', 'onnx']) d = await d.getDirectoryHandle(p); opfs = (await (await d.getFileHandle('model_q4f16.onnx')).getFile()).size; } catch {}
    let cached = 0; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/Qwen/.test(r.url)) cached++;
    return { opfs, cached };
  });
  where.opfs > 1e9 && where.cached === 0 ? ok(`im Datei-Speicher: ${(where.opfs / 1e9).toFixed(2)} GB, nichts im Browser-Cache (Safari-„Internal error“ behoben)`) : fail('Speicherort ' + JSON.stringify(where));
  await page.locator('[data-testid=llm-section]').screenshot({ path: out + 'llm-section.png' });
  await page.waitForSelector('[data-testid=llm-support]');
  const sup = await page.locator('[data-testid=llm-support]').innerText();
  await page.click('.fixed.inset-0 button[aria-label=Schließen]');

  console.log('   Geräteprüfung: ' + sup);
  console.log('▶ Internet gesperrt – KI-Text im Planer');
  blockExternal = true;
  const before = external.length;
  await page.click('[data-testid=home-planner]');
  await page.click('[data-testid=post-new]');
  await page.click('[data-testid=post-pl-tiktok]');
  await page.fill('[data-testid=post-caption]', 'Kabinen-Tour auf dem Kreuzfahrtschiff, Balkonkabine Deck 9, Blick aufs Meer');
  if (/nicht geeignet/.test(sup)) {
    // Ohne WebGPU (wie in diesem Test-Browser): klare Meldung statt Absturz
    await page.click('[data-testid=post-ai]');
    await page.waitForSelector('text=Sprach-KI geht auf diesem Gerät nicht', { timeout: 10000 }).then(() => ok('ohne WebGPU: ehrliche Meldung, kein Absturz, kein Fake-Text')).catch(() => fail('keine Meldung ohne WebGPU'));
    (await page.locator('[data-testid=post-ai-box]').count()) === 0 ? ok('kein Entwurf angezeigt') : fail('Entwurf trotz fehlendem WebGPU');
  } else {
    const t0 = Date.now();
    await page.click('[data-testid=post-ai]');
    await page.waitForSelector('[data-testid=post-ai-apply]', { timeout: 900000 });
    console.log('   ' + (await page.locator('[data-testid=post-ai-box]').innerText()).replace(/\n/g, '\n   '));
    await page.click('[data-testid=post-ai-apply]');
    const cap = await page.inputValue('[data-testid=post-caption]');
    cap.length > 10 ? ok(`KI-Text übernommen in ${((Date.now() - t0) / 1000).toFixed(0)} s: „${cap}“`) : fail('KI-Text ' + cap);
  }
  await page.screenshot({ path: out + 'llm-planner.png' });
  external.length === before ? ok('keine Internet-Anfrage nach dem Download') : fail('extern: ' + external.slice(before).join(', '));
} catch (e) { fail(String(e).slice(0, 500)); await page.screenshot({ path: out + 'llm-fail.png' }).catch(() => {}); }
await browser.close();
rmSync(profileDir, { recursive: true, force: true });
server.kill(); files.close();
console.log(failed ? 'FEHLGESCHLAGEN' : 'ALLES OK');
process.exit(failed ? 1 : 0);
