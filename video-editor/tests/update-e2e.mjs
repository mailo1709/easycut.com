// App-Update: „Nach Update suchen“ vergleicht mit version.json; hängt ein Update, installiert „Neu installieren“
// die Offline-Kopie frisch – Projekte bleiben erhalten. Läuft mit echtem Service Worker.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const PORT = 4185, BASE = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root });
await new Promise((r) => setTimeout(r, 3000));
let failed = false;
const ok = (s) => console.log('  ✓', s);
const fail = (s) => { console.log('  ✗', s); failed = true; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('   [pageerror]', e.message));
try {
  await page.goto(BASE);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 60000 });
  ok('Service Worker aktiv (Offline-Kopie installiert)');
  // Ein Projekt anlegen, das den Neuinstall überleben muss
  await page.click('[data-testid=new-project]');
  await page.click('[data-testid=np-create]');
  await page.waitForSelector('[data-testid=preview-canvas]');
  await page.goto(BASE);
  const nBefore = await page.evaluate(() => new Promise((res) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { const c = q.result.transaction('projects').objectStore('projects').count(); c.onsuccess = () => res(c.result); }; }));
  await page.click('[data-testid=home-settings]');
  await page.click('[data-testid=uc-check]');
  await page.waitForSelector('[data-testid=uc-status]', { timeout: 60000 });
  (await page.getAttribute('[data-testid=uc-status]', 'data-status')) === 'aktuell' ? ok('Gleiche Version online → „neueste Version“') : fail('Status ' + (await page.innerText('[data-testid=uc-status]')));
  // Online liegt angeblich eine neuere Version, aber kein neuer Service Worker kommt an (wie auf dem iPad)
  await page.route('**/version.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '9.9.9+neu' }) }));
  await page.click('[data-testid=uc-check]');
  await page.waitForFunction(() => document.querySelector('[data-testid=uc-status]')?.getAttribute('data-status') === 'haengt', null, { timeout: 60000 });
  ok('Neuere Version online, Update kommt nicht an → „Neu installieren“ angeboten: ' + (await page.innerText('[data-testid=uc-online]')));
  await page.unroute('**/version.json*');
  await page.click('[data-testid=uc-reinstall]');
  await page.waitForURL(/\?v=\d+/, { timeout: 30000 });
  await page.waitForSelector('[data-testid=version]');
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 60000 });
  const after = await page.evaluate(() => new Promise((res) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { const c = q.result.transaction('projects').objectStore('projects').count(); c.onsuccess = () => res(c.result); }; }));
  after === nBefore && nBefore > 0 ? ok(`Neu installiert, Offline-Kopie wieder aktiv, Projekte erhalten (${after})`) : fail(`Projekte vorher ${nBefore}, nachher ${after}`);
} catch (e) { fail(String(e).slice(0, 400)); }
await browser.close();
server.kill();
console.log(failed ? 'FEHLGESCHLAGEN' : 'ALLES OK');
process.exit(failed ? 1 : 0);
