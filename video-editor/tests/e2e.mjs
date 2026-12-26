// End-to-End-Test (erwartet vorher `npm run build`).
// Aufruf: node tests/e2e.mjs [phone|tablet] [all|noexport]
// Startet `vite preview`, testet Offline-Start, Import, Touch-Timeline, Aufnahme und Export.
import { createRequire } from 'node:module';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('./out/', import.meta.url));
const fx = (n) => fileURLToPath(new URL('./fixtures/' + n, import.meta.url));
mkdirSync(out, { recursive: true });
const DEVICE = process.argv[2] || 'phone';
const ONLY = process.argv[3] || 'all';
const PORT = 4173;
const BASE = process.env.E2E_BASE || `http://localhost:${PORT}/`;

const server = process.env.E2E_BASE ? null : spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
if (server) await new Promise((res) => { server.stdout.on('data', (d) => { if (String(d).includes('localhost')) res(); }); setTimeout(res, 8000); });

const step = (s) => console.log('▶', s);
const ok = (s) => console.log('  ✓', s);
let failed = false;
const fail = (s) => { console.log('  ✗', s); failed = true; };

const LAUNCH_ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'];
const ctxOpts = DEVICE === 'phone'
  ? { ...devices['iPhone 14'], deviceScaleFactor: 1, permissions: ['microphone', 'camera'] }
  : { viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1, hasTouch: true, permissions: ['microphone', 'camera'] };
// Echtes Browser-Profil auf der Festplatte (wie auf dem Gerät): In einem flüchtigen Kontext hält Chromium
// den Dateispeicher (OPFS) nur im Arbeitsspeicher und verliert ihn bei langen Exporten.
const profileDir = mkdtempSync(join(tmpdir(), 'seacut-e2e-'));
const ctx = await chromium.launchPersistentContext(profileDir, { ...ctxOpts, args: LAUNCH_ARGS });
const page = ctx.pages()[0] ?? (await ctx.newPage());
const cdp = await ctx.newCDPSession(page);
const external = [];
page.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u); });
page.on('console', (m) => { if (m.type() === 'error' || /\[media\]/.test(m.text())) console.log('   [console]', m.text().slice(0, 300)); });
let rqFails = 0;
page.on('requestfailed', async (r) => {
  if (++rqFails > 3) return;
  const u = r.url();
  const info = await page.evaluate(async (u) => {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.src === u).map((v) => ({ asset: v.dataset.asset, clip: v.dataset.clip, rs: v.readyState, err: v.error?.code }));
    const names = await new Promise((res) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { try { const g = q.result.transaction('assets').objectStore('assets').getAll(); g.onsuccess = () => res(g.result.filter((a) => vids.some((v) => v.asset === a.id)).map((a) => (a.title ?? a.name) + ' ' + a.path)); } catch (e) { res(String(e)); } }; });
    // Was liegt gerade noch im Speicher? (Dateien je Ordner + Belegung)
    const counts = {};
    try {
      const root = await navigator.storage.getDirectory();
      async function walk(d, p) { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') await walk(h, p + n + '/'); else counts[p] = (counts[p] || 0) + 1; } }
      await walk(root, '');
    } catch (e) { counts.err = String(e); }
    const est = await navigator.storage.estimate().catch(() => ({}));
    const persisted = await navigator.storage.persisted?.().catch(() => null);
    return { vids, names, counts, usageMB: Math.round((est.usage || 0) / 1e6), quotaMB: Math.round((est.quota || 0) / 1e6), persisted };
  }, u).catch((e) => String(e));
  console.log('   [requestfailed]', u.slice(-12), r.failure()?.errorText, r.resourceType(), JSON.stringify(info));
});
const pageErrors = [];
page.on('pageerror', (e) => { pageErrors.push(e.message); console.log('   [pageerror]', e.message); });

// ── Helfer ──
const sleep = (ms) => page.waitForTimeout(ms);
async function openPanel(id) {
  const sel = `[data-testid=main-${id}]`;
  if (!(await page.locator(sel).isVisible())) await page.locator('[data-testid=tool-back]').click(); // Auswahl aufheben → Haupt-Reiter
  await page.click(sel);
}
async function closePanel() {
  const c = page.locator('[data-testid=sheet-close]');
  if (await c.isVisible()) await c.click();
  // Fokus von Reglern nehmen, sonst landen spätere Pfeiltasten im Regler (Tablet: Seitenleiste bleibt offen)
  await page.evaluate(() => document.activeElement?.blur?.());
}
// Clip-Werkzeug öffnen: direkt in der Leiste, sonst über „Alle“ (gruppiert) – wie ein Nutzer mit höchstens 2 Tippern
async function tool(id) {
  const direct = page.locator(`[data-testid=tool-${id}]`);
  if (await direct.isVisible().catch(() => false)) { await direct.click(); return; }
  await page.locator('[data-testid=tool-all]').click();
  await page.locator(`[data-testid=all-${id}]`).click();
}
async function center(loc) { const { b, x } = await visibleX(loc); return { x: b.x + x, y: b.y + b.height / 2 }; }
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
async function longPress(p, holdMs = 600) { await touch('touchStart', [p]); await sleep(holdMs); }
async function dragTouch(from, to, steps = 12) {
  for (let i = 1; i <= steps; i++) { await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
}
// Sichtbaren Teil des Clips antippen (links verdeckt die Spurkopf-Spalte)
async function visibleX(loc) {
  const b = await loc.boundingBox();
  const tl = await page.locator('[data-testid=timeline]').boundingBox();
  const head = await page.locator('[data-testid^=track-]').first().boundingBox();
  const l = Math.max(b.x, (head ? head.x + head.width : tl.x + 30) + 6), r = Math.min(b.x + b.width, tl.x + tl.width - 4);
  return { b, x: Math.min(Math.max(4, (r > l ? Math.min(l + 40, (l + r) / 2) : b.x + b.width / 2) - b.x), b.width - 2) };
}
async function tapClip(loc) { await loc.scrollIntoViewIfNeeded(); await sleep(150); const { b, x } = await visibleX(loc); await loc.tap({ position: { x, y: b.height / 2 } }); await sleep(120); }
async function selectClip(loc) {
  await tapClip(loc);
  // Tippen schaltet um – sicherstellen, dass er ausgewählt ist
  if (!(await page.locator('[data-testid=tool-back]').isVisible())) await tapClip(loc);
}
async function syncCheck(label) {
  await sleep(250);
  const r = await page.locator('[data-testid=timeline]').evaluate((el) => ({ sl: el.scrollLeft, z: +el.dataset.zoom, t: +el.dataset.time, max: el.scrollWidth - el.clientWidth }));
  const want = Math.min(r.t * r.z, r.max);
  // Sichtbar prüfen: Lineal-Markierung 0:00 + t·Zoom muss genau unter dem Abspielkopf (Mitte) liegen
  const vis = await page.evaluate(() => {
    const tl = document.querySelector('[data-testid=timeline]');
    const tick = tl.querySelector('[data-tick="0"]');
    const tr = tl.getBoundingClientRect();
    return { tickX: tick.getBoundingClientRect().left, center: tr.left + tr.width / 2 };
  });
  const under = (vis.center - vis.tickX) / r.z;
  Math.abs(r.sl - want) < 3 && Math.abs(under - Math.min(r.t, r.max / r.z)) < 0.05 ? ok(`Abspielkopf synchron (${label})`) : fail(`Abspielkopf asynchron (${label}): scroll ${r.sl.toFixed(0)}/${want.toFixed(0)}, sichtbar ${under.toFixed(2)} s statt ${r.t} s`);
}

const clipStart = (loc) => loc.evaluate((el) => parseFloat(el.style.left));

try {
  step(`Gerät: ${DEVICE}`);
  step('App laden & Service Worker');
  await page.goto(BASE);
  await page.waitForSelector('[data-testid=new-project]');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  await page.reload();
  await page.waitForSelector('[data-testid=new-project]');
  const cached = await page.evaluate(async () => { const keys = await caches.keys(); let n = 0; for (const k of keys) n += (await (await caches.open(k)).keys()).length; return n; });
  cached > 40 ? ok(`Precache: ${cached} Dateien`) : fail(`Precache nur ${cached}`);

  step('Offline neu laden');
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('[data-testid=new-project]', { timeout: 10000 });
  ok('App startet offline');

  step('Mediathek: Demo-Paket + ZIP-Import');
  await page.click('[data-testid=manage-library]');
  await page.click('[data-testid=dc-tab-create]');
  await page.waitForSelector('[data-testid=gen-gen-sfx]');
  await page.click('[data-testid=demo-pack]');
  await page.waitForFunction(() => document.body.innerText.includes('Demo-Paket installiert'), null, { timeout: 60000 });
  await page.setInputFiles('[data-testid=zip-input]', fx('testpack.zip'));
  await page.waitForFunction(() => /\d+ Medien aus testpack\.zip importiert/.test(document.body.innerText), null, { timeout: 60000 });
  ok('Demo-Paket + Testpaket importiert');

  step('Data Center: Material erzeugen');
  for (const id of ['gen-sfx', 'gen-music', 'gen-stickers', 'gen-loops']) {
    await page.click(`[data-testid=gen-sample-${id}]`);
    const want = id === 'gen-loops' ? 4 : 12;
    await page.waitForFunction(([id, want]) => !document.querySelector(`[data-testid=gen-stop-${id}]`) && (document.querySelector(`[data-testid=gen-count-${id}]`)?.innerText || '').startsWith(want + ' /'), [id, want], { timeout: 240000 }).catch(() => {});
    const got = (await page.locator(`[data-testid=gen-count-${id}]`).innerText()).split('\n')[0];
    got.startsWith(want + ' /') ? ok(`${id}: ${got}`) : fail(`${id}: nur ${got}`);
  }

  step('Data Center: Medien verwalten');
  const assetCount = (cat) => page.evaluate((cat) => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const db = r.result; const q = db.transaction('assets').objectStore('assets').getAll(); q.onsuccess = () => { res(q.result.filter((a) => a.category === cat).length); db.close(); }; }; }), cat);
  await page.click('[data-testid=dc-tab-manage]');
  await page.click('[data-testid=dc-cat-sfx]');
  await page.waitForSelector('[data-testid=dc-browser] [data-testid=add-asset]');
  await page.selectOption('[data-testid=dc-browser] [data-testid=lib-sort]', 'new');
  ok('Sortieren nach „neueste“');
  const sfx0 = await assetCount('sfx');
  await page.click('[data-testid=dc-browser] [data-testid=lib-select]');
  const picks = page.locator('[data-testid=dc-browser] [data-testid=pick-asset]');
  await picks.nth(0).click(); await picks.nth(1).click();
  (await page.locator('[data-testid=sel-count]').innerText()).includes('2') ? ok('2 Medien ausgewählt') : fail('Auswahl zählt falsch');
  page.once('dialog', (d) => d.accept());
  await page.click('[data-testid=sel-delete]');
  for (let i = 0; i < 40 && (await assetCount('sfx')) !== sfx0 - 2; i++) await page.waitForTimeout(250);
  (await assetCount('sfx')) === sfx0 - 2 ? ok(`Mehrfach-Löschen: ${sfx0} → ${sfx0 - 2}`) : fail('Mehrfach-Löschen hat nicht geklappt');
  await page.click('[data-testid=sel-done]');
  await page.locator('[data-testid=dc-browser] [data-testid=asset-more]').first().click();
  await page.waitForSelector('[data-testid=item-sheet]');
  await page.fill('[data-testid=item-name]', 'Mein Lieblingswhoosh');
  await page.click('[data-testid=item-rename]');
  await page.waitForFunction(() => document.body.innerText.includes('Umbenannt'));
  ok('Einzeln umbenannt');
  await page.click('[data-testid=item-play]');
  await page.waitForSelector('[data-testid=item-play]:has-text("stoppen")');
  ok('Sound im Bearbeiten-Fenster anhörbar');
  const music0 = await assetCount('music');
  await page.click('[data-testid=item-move]');
  await page.click('[data-testid=move-picker] [data-testid=move-cat-music]');
  await page.click('[data-testid=move-picker] [data-testid=move-sub-chill]');
  await page.waitForFunction(() => /verschoben nach Musik · chill/.test(document.body.innerText));
  (await assetCount('music')) === music0 + 1 ? ok('Sound zu Musik (Stimmung chill) verschoben') : fail('Verschieben einzeln');
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').last().click();
  await page.click('[data-testid=dc-browser] [data-testid=lib-select]');
  const sfxPrev = await assetCount('sfx');
  const picks2 = page.locator('[data-testid=dc-browser] [data-testid=pick-asset]');
  await picks2.nth(0).click(); await picks2.nth(1).click();
  await page.click('[data-testid=sel-move]');
  await page.click('[data-testid=move-picker] [data-testid=move-cat-sfx]');
  await page.click('[data-testid=move-picker] [data-testid=move-sub-whoosh]');
  await page.waitForFunction(() => /2 verschoben nach Soundeffekte · whoosh/.test(document.body.innerText));
  const whoosh = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const db = r.result; const q = db.transaction('assets').objectStore('assets').getAll(); q.onsuccess = () => { res(q.result.filter((a) => a.category === 'sfx' && a.sub === 'whoosh').length); db.close(); }; }; }));
  whoosh >= 2 && (await assetCount('sfx')) === sfxPrev ? ok(`Mehrere Sounds auf einmal zur Art „whoosh“ verschoben (${whoosh} whoosh)`) : fail('Mehrfach-Verschieben');
  // Stapel-Menü: Kamera-Daten lesen (bei Sounds: 0 Videos, aber ehrliche Meldung)
  await picks2.nth(0).click();
  await page.selectOption('[data-testid=sel-batch]', 'info');
  await page.waitForFunction(() => /Videos: Bildrate, Codec/.test(document.body.innerText), null, { timeout: 8000 }).then(() => ok('Stapelverarbeitung: Kamera-Daten lesen läuft'), () => fail('Stapel-Menü ohne Rückmeldung'));
  await page.click('[data-testid=sel-done]');
  await page.click('[data-testid=dc-tab-import]');
  (await page.locator('[data-testid=dc-recommended] > div').count()) >= 8 ? ok('Empfohlene Quellen mit Links sichtbar') : fail('Empfehlungsliste fehlt');
  await page.click('.fixed.inset-0 button[aria-label=Schließen]');

  step('Startseite: Bereiche');
  const closeModal = () => page.click('.fixed.inset-0 button[aria-label=Schließen]');
  await page.click('[data-testid=home-effects]');
  await page.waitForSelector('[data-testid=gallery-canvas]');
  await page.click('[data-testid=effects-gallery] button:has-text("Übergänge")');
  await page.waitForTimeout(300);
  const galleryPx = await page.evaluate(() => { const c = document.querySelector('[data-testid=gallery-canvas]'); const t = document.createElement('canvas'); t.width = 20; t.height = 20; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 20, 20); const d = g.getImageData(0, 0, 20, 20).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s; });
  galleryPx > 1000 ? ok('Effekt-Galerie zeigt Live-Vorschau') : fail('Galerie-Vorschau leer');
  await page.click('[data-testid=effects-gallery] button:has-text("Looks")');
  await page.waitForTimeout(400);
  const looksPx = await page.evaluate(() => { const c = document.querySelector('[data-testid=gallery-canvas]'); const t = document.createElement('canvas'); t.width = 20; t.height = 20; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 20, 20); const d = g.getImageData(0, 0, 20, 20).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s; });
  looksPx > 1000 ? ok('Looks (3D-LUT) in der Galerie sichtbar') : fail('Looks-Vorschau schwarz');
  await closeModal();
  await page.click('[data-testid=home-fonts]');
  await page.setInputFiles('[data-testid=font-input]', fx('font.ttf'));
  await page.waitForFunction(() => document.body.innerText.includes('hinzugefügt'), null, { timeout: 10000 });
  ok('Eigene Schrift importiert');
  await closeModal();
  await page.click('[data-testid=home-ai]');
  (await page.locator('[data-testid=ai-tools]').innerText()).includes('nicht möglich') ? ok('KI-Werkzeuge mit ehrlichem Status') : fail('KI-Liste');
  await closeModal();
  await page.click('[data-testid=home-settings]');
  await page.click('[data-testid=haptics-toggle]');
  (await page.evaluate(() => localStorage.getItem('seacut.haptics'))) === 'off' ? ok('Haptik abschaltbar') : fail('Haptik-Schalter');
  await page.click('[data-testid=haptics-toggle]');
  await page.click('[data-testid=open-storage]');
  await page.waitForSelector('[data-testid=area-app]', { timeout: 30000 });
  const appBytes = await page.locator('[data-testid=area-app]').innerText();
  /MB/.test(appBytes) && (await page.locator('[data-testid=area-media-image]').count()) === 1 ? ok('Speicher-Übersicht: ' + appBytes.replace(/\s+/g, ' ').slice(0, 80)) : fail('Speicher-Übersicht: ' + appBytes);
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').last().click();
  await closeModal();

  step('Selbst erzeugen (ohne Internet): Übergänge, Hintergründe, Looks');
  await page.click('[data-testid=open-downloads-home]');
  for (const id of ['gen-masks', 'gen-backgrounds', 'gen-looks']) {
    await page.click(`[data-testid=gen-sample-${id}]`);
    await page.waitForFunction((id) => /^12 \//.test(document.querySelector(`[data-testid=gen-count-${id}]`)?.textContent || ''), id, { timeout: 120000 });
  }
  ok('Je 12 Übergangs-Masken, Hintergründe und Looks offline erzeugt');
  await page.click('[data-testid=preset-50]');
  const planOn = await page.locator('[data-testid=preset-50]').getAttribute('class');
  /opt-on/.test(planOn || '') ? ok('50-GB-Plan auswählbar') : fail('50-GB-Plan');
  // Offline-Vorlesestimme: Sprach-Baustein (espeak-ng/Piper, WASM) läuft ohne Internet
  await page.locator('[data-testid=voice-selftest]').scrollIntoViewIfNeeded();
  await page.click('[data-testid=voice-selftest]');
  await page.waitForFunction(() => /Sprach-Baustein (funktioniert|:)/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  {
    const txt = await page.evaluate(() => document.body.innerText);
    const m = txt.match(/Sprach-Baustein funktioniert offline \((\d+) Laute/);
    m && +m[1] > 20 ? ok(`Vorlesestimme: Aussprache-Baustein offline (${m[1]} Laute)`) : fail('Vorlese-Selbsttest: ' + (txt.match(/Sprach-Baustein[^\n]*/) || ['keine Meldung'])[0]);
    (await page.locator('[data-testid^=voice-dl-]').count()) === 4 ? ok('4 deutsche Stimmen im Download-Center') : fail('Stimmenliste');
  }
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();

  step('Posting-Planer: Zeit, Plattformen, Text, Hashtags, Erinnerung, Kalender');
  {
    const plErr0 = pageErrors.length;
    await page.click('[data-testid=home-planner]');
    await page.waitForSelector('[data-testid=planner]');
    await page.click('[data-testid=post-new]');
    await page.waitForSelector('[data-testid=post-editor]');
    await page.click('[data-testid=post-pl-instagram]');
    await page.fill('[data-testid=post-caption]', 'Sonnenuntergang auf Deck 12');
    await page.fill('[data-testid=post-tag-input]', '#Urlaub meer #urlaub');
    await page.click('[data-testid=post-tag-add]');
    await page.click('[data-testid="post-sugg-Kreuzfahrt"]');
    const tagsShown = await page.locator('[data-testid=post-tags] button').count();
    // Zeitpunkt knapp in der Vergangenheit → Warnung + sofort fällige Erinnerung
    const past = await page.evaluate(() => { const d = new Date(Date.now() - 30000); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; });
    await page.fill('[data-testid=post-time]', past);
    await page.click('[data-testid=post-save]');
    await page.waitForSelector('[data-testid=post-card]');
    const posts = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const q = r.result.transaction('posts').objectStore('posts').getAll(); q.onsuccess = () => res(q.result); }; }));
    const p0 = posts[0];
    posts.length === 1 && p0.platforms.join() === 'tiktok,instagram' && p0.tags.length === tagsShown && p0.tags.length === 8 && p0.caption.includes('Deck 12')
      ? ok(`Beitrag geplant: ${p0.platforms.join(' + ')}, ${p0.tags.length} Hashtags (ohne Doppelte)`) : fail('Planer gespeichert: ' + JSON.stringify(posts).slice(0, 300));
    // Erinnerung: beim Zurückkehren in die App sofort geprüft
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const reminded = await page.waitForFunction(() => document.body.innerText.includes('Zeit zum Posten'), null, { timeout: 35000 }).then(() => true, () => false);
    reminded ? ok('Erinnerung „Zeit zum Posten“ erscheint') : fail('Keine Erinnerung');
    const [ics] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=post-ics]')]);
    const icsText = readFileSync(await ics.path(), 'utf8');
    /BEGIN:VALARM/.test(icsText) && /#Urlaub/.test(icsText) ? ok('Kalender-Eintrag (.ics) mit Erinnerung') : fail('ICS: ' + icsText.slice(0, 200));
    await page.screenshot({ path: out + `${DEVICE}-planner.png` });
    await page.click('[data-testid=post-done]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=post-card]'));
    await page.click('[data-testid=post-tab-done]');
    (await page.locator('[data-testid=post-card]').count()) === 1 ? ok('Als gepostet markiert') : fail('Erledigt fehlt');
    page.once('dialog', (d) => d.accept());
    await page.click('[data-testid=post-delete]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=post-card]'));
    await closeModal();
    pageErrors.length === plErr0 ? ok('Planer ohne Fehler') : fail('Fehler im Planer: ' + pageErrors.slice(plErr0).join(' | '));
  }

  step('Projekt anlegen');
  await page.click('[data-testid=new-project]');
  await page.click('[data-testid=np-create]');
  await page.waitForSelector('[data-testid=preview-canvas]');
  const layout = await page.locator('[data-layout]').getAttribute('data-layout');
  layout === (DEVICE === 'phone' ? 'phone' : 'tablet') ? ok(`Layout: ${layout}`) : fail('Layout ' + layout);
  // Touch-Ziele ≥ 44 px in der Werkzeugleiste
  const small = await page.$$eval('[data-testid=bottombar] button', (bs) => bs.filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length);
  small === 0 ? ok('Alle Werkzeug-Buttons ≥ 44 px') : fail(`${small} Buttons < 44 px`);

  step('Medien hinzufügen (Bottom-Sheet)');
  await openPanel('library');
  await page.click('[data-testid=tab-user]');
  await page.setInputFiles('[data-testid=user-file-input]', fx('clip.webm'));
  await page.waitForSelector('[data-testid=thumb]', { timeout: 20000 });
  await page.click('[data-testid=tab-image]');
  const thumbs = page.locator('[data-testid=thumb] [data-testid=add-asset]');
  await thumbs.nth(0).click();
  await thumbs.nth(1).click();
  await page.click('[data-testid=tab-user]');
  await page.locator('[data-testid=thumb] [data-testid=add-asset]').first().click();
  await page.click('[data-testid=tab-image]');
  await page.locator('[data-testid=lib-search]').fill('testbild');
  await page.locator('[data-testid=thumb] [data-testid=add-asset]').first().click();
  await closePanel();
  const vids = await page.locator('[data-testid=clip-video]').count();
  vids === 4 ? ok('4 Clips auf der Video-Spur') : fail('Video-Clips: ' + vids);

  await openPanel('audio');
  await page.click('[data-testid=tab-music]');
  await page.locator('[data-testid=lib-search]').fill('episch');
  await page.locator('[data-testid=audio-row] [data-testid=add-asset]').first().click();
  await page.click('[data-testid=tab-sfx]');
  await page.locator('[data-testid=lib-search]').fill('');
  await page.locator('[data-testid=audio-row] [data-testid=add-asset]').first().click();
  await closePanel();
  await openPanel('library');
  await page.click('[data-testid=tab-overlay]');
  await page.locator('[data-testid=thumb] [data-testid=add-asset]').first().click();
  await closePanel();
  await openPanel('text');
  await page.locator('[data-testid=add-text]').first().click();
  await closePanel();
  await tool('clip-text');
  await page.locator('[data-testid=text-content]').fill('DIE NACHT AUF SEE');
  await closePanel();
  ok('Musik, Sound, Overlay, Text hinzugefügt');
  // Doppeltipp auf den Text-Clip → großes Eingabefeld
  {
    const tcl = page.locator('[data-testid=clip-text]').first();
    const box = await tcl.boundingBox();
    const cx = box.x + Math.min(box.width / 2, 40), cy = box.y + box.height / 2;
    await page.mouse.click(cx, cy); await page.waitForTimeout(120); await page.mouse.click(cx, cy);
    await page.waitForSelector('[data-testid=text-quick]', { timeout: 5000 });
    await page.locator('[data-testid=text-quick-input]').fill('Neu am Meer');
    const shown = await tcl.innerText();
    await page.locator('[data-testid=text-quick-input]').fill('DIE NACHT AUF SEE');
    await page.click('[data-testid=text-quick-done]');
    await page.waitForSelector('[data-testid=text-quick]', { state: 'detached' });
    shown.includes('Neu am Meer') ? ok('Doppeltipp auf Text öffnet großes Eingabefeld, Text ändert sich sofort') : fail('Text-Schnelleingabe: ' + shown);
  }

  step('Übergänge & Filter über Clip-Werkzeuge');
  for (const [i, tr] of [[1, 'glitch'], [2, 'circle'], [3, 'whipleft']]) {
    await selectClip(page.locator('[data-testid=clip-video]').nth(i));
    await tool('clip-transition');
    if (tr === 'whipleft') {
      // Bewegte Vorschaubilder (wie bei CapCut) für die beliebten Übergänge
      const n = await page.waitForFunction(() => document.querySelectorAll('[data-testid=transition-grid] [data-testid=tr-preview]').length >= 8, null, { timeout: 20000 }).then(() => page.locator('[data-testid=transition-grid] [data-testid=tr-preview]').count(), () => 0);
      const anim = await page.locator('[data-testid=tr-preview]').first().evaluate((el) => getComputedStyle(el).animationName);
      n >= 8 && anim === 'tr-sprite' ? ok(`Übergänge mit bewegter Vorschau (${n} Kacheln)`) : fail(`Übergangs-Vorschau: ${n} Kacheln, Animation ${anim}`);
      await page.screenshot({ path: out + `${DEVICE}-transitions.png` });
    }
    if (!(await page.locator(`[data-testid=tr-${tr}]`).count())) await page.click('[data-testid=tr-tab-all]');
    await page.click(`[data-testid=tr-${tr}]`);
    await closePanel();
  }
  await tool('clip-filter');
  await page.click('[data-testid=filter-cinematic]');
  await closePanel();
  {
    // Creator-Suite: eigenes Seitenverhältnis nur für diese Szene (16:9 im 9:16-Projekt, Rest unscharf)
    const shot = async () => { const b64 = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64'); return page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 18; t.height = 32; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 18, 32); return Array.from(g.getImageData(0, 0, 18, 32).data); }, b64); };
    const a0 = await shot();
    await tool('clip-motion');
    await page.click('[data-testid="scene-ar-16:9"]');
    await closePanel(); await sleep(700);
    const a1 = await shot();
    // obere Bildzeile (Unschärfe-Bereich) vs. Mitte: Mitte muss sich vom unscharfen Rand unterscheiden
    let dTop = 0; for (let i = 0; i < 18 * 4 * 4; i++) dTop += Math.abs(a0[i] - a1[i]); dTop /= 18 * 4 * 4;
    await sleep(900);
    const fr = (await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => b.updatedAt - a.updatedAt)[0].data); }; }))).clips.find((c) => c.frame)?.frame;
    fr && Math.abs(fr.aspect - 16 / 9) < 0.01 && fr.bg === 'blur' && dTop > 2 ? ok(`Szenen-Format 16:9 mit Unschärfe-Rand (Rand-Δ ${dTop.toFixed(1)})`) : fail('Szenen-Format ' + JSON.stringify({ fr, dTop }));
    await tool('clip-motion');
    await page.click('[data-testid="scene-ar-Projekt"]');
    await closePanel();
  }
  {
    await sleep(1300);
    const types = (await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => b.updatedAt - a.updatedAt)[0].data); }; }))).clips.filter((c) => c.track === 'video').map((c) => c.transitionIn?.type).filter(Boolean);
    types.includes('whipleft') && types.includes('glitch') ? ok('3 Übergänge + Filter gesetzt (' + types.join(', ') + ')') : fail('Übergänge: ' + types.join(','));
  }
  await syncCheck('nach Clip-Auswahl');

  step('Long-Press-Menü, Ziehen mit Einrasten, Pinch-Zoom');
  const sfx = page.locator('[data-testid=clip-sfx]').first();
  await sfx.scrollIntoViewIfNeeded();
  await sleep(300);
  let p = await center(sfx);
  await longPress(p);
  await page.screenshot({ path: out + 'lp-hold.png' });
  await touch('touchEnd', []);
  await sleep(250);
  (await page.locator('[data-testid=clip-menu]').isVisible()) ? ok('Long-Press öffnet Kontextmenü') : fail('kein Kontextmenü');
  await page.screenshot({ path: out + 'menu.png' });
  await sleep(450);
  await page.locator('[data-testid=clip-menu]').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.locator('[data-testid=clip-menu]').waitFor({ state: 'hidden' }).catch(() => {});
  const before = await clipStart(sfx);
  p = await center(sfx);
  await longPress(p);
  await dragTouch(p, { x: p.x + 90, y: p.y });
  await touch('touchEnd', []);
  await sleep(200);
  const after = await clipStart(sfx);
  after > before + 40 ? ok(`Clip per Long-Press verschoben (${before}px → ${after}px)`) : fail(`Verschieben: ${before} → ${after}`);
  (await page.locator('[data-testid=clip-menu]').isVisible()) ? fail('Menü nach Ziehen offen') : ok('Kein Menü nach dem Ziehen');
  await page.keyboard.press('Control+z');
  const undone = await clipStart(sfx);
  Math.abs(undone - before) < 1 ? ok('Verschieben ist rückgängig machbar (1 Schritt)') : fail(`Undo nach Verschieben: ${undone} statt ${before}`);
  // Pinch
  const tl = await page.locator('[data-testid=timeline]').boundingBox();
  const vclip = page.locator('[data-testid=clip-video]').first();
  const w0 = (await vclip.boundingBox()).width;
  const cy = tl.y + tl.height * 0.6, cx = tl.x + tl.width / 2;
  await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [{ x: cx - 30 - i * 8, y: cy }, { x: cx + 30 + i * 8, y: cy }]); await sleep(16); }
  await touch('touchEnd', []);
  await sleep(200);
  const w1 = (await vclip.boundingBox()).width;
  await syncCheck('nach Pinch');
  w1 > w0 * 1.5 ? ok(`Pinch-Zoom (${w0.toFixed(0)}px → ${w1.toFixed(0)}px)`) : fail(`Pinch: ${w0} → ${w1}`);

  step('Undo/Redo & Teilen');
  await page.keyboard.press('Escape');
  const count0 = await page.locator('[data-testid^=clip-]').count();
  await selectClip(page.locator('[data-testid=clip-video]').first());
  await page.click('[data-testid=delete]');
  const c1 = await page.locator('[data-testid^=clip-]').count();
  await page.keyboard.press('Control+z');
  const c2 = await page.locator('[data-testid^=clip-]').count();
  c1 === count0 - 1 && c2 === count0 ? ok(`Löschen + Undo (${count0}→${c1}→${c2})`) : fail(`Undo ${count0}/${c1}/${c2}`);
  await selectClip(page.locator('[data-testid=clip-video]').first());
  await page.keyboard.press('Home');
  for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight');
  await page.click('[data-testid=split]');
  const v2 = await page.locator('[data-testid=clip-video]').count();
  v2 === 5 ? ok('Clip bei 1,5 s geteilt') : fail('Split: ' + v2);
  await syncCheck('nach Tastatur');

  step('Voiceover aufnehmen (Fake-Mikrofon)');
  await page.keyboard.press('Home');
  await openPanel('audio');
  await page.click('[data-testid=record]');
  await sleep(800);
  await page.locator('label:has-text("Countdown") input').uncheck();
  await page.click('[data-testid=rec-start]');
  await sleep(2500);
  await page.click('[data-testid=rec-stop]');
  await page.waitForSelector('[data-testid=clip-voice]', { timeout: 10000 });
  await closePanel();
  ok('Voiceover-Clip auf der Spur');

  step('Wiedergabe & Vorschau');
  await page.keyboard.press('Home');
  await page.click('[data-testid=play]');
  await sleep(1500);
  await page.click('[data-testid=play]');
  const png = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
  const lum = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const t = document.createElement('canvas'); t.width = 36; t.height = 64;
    const g = t.getContext('2d'); g.drawImage(img, 0, 0, 36, 64);
    const d = g.getImageData(0, 0, 36, 64).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4) / 3;
  }, png);
  lum > 10 ? ok('Vorschau zeigt Bild (Helligkeit ' + lum.toFixed(0) + ')') : fail('Vorschau schwarz (' + lum + ')');
  await page.screenshot({ path: out + `${DEVICE}-editor.png` });
  await page.locator('[data-testid=clip-video]').nth(1).tap();
  await sleep(200);
  await page.screenshot({ path: out + `${DEVICE}-selected.png` });
  await syncCheck('nach Abspielen + Tippen');
  await openPanel('transitions').catch(() => {});
  await sleep(200);
  await page.screenshot({ path: out + `${DEVICE}-sheet.png` });
  await closePanel();

  step('Effekte, Keyframes, Maske, Rückwärts, Tempokurve, Chroma Key');
  const vclips = page.locator('[data-testid=clip-video]');
  await selectClip(vclips.nth(2));
  await tool('clip-effect'); await page.click('[data-testid=fx-vhs]'); await closePanel();
  await tool('clip-transform'); await page.click('[data-testid=kf-add]');
  await page.locator('[data-testid=tr-scale]').fill('0.6'); await closePanel();
  await tool('clip-mask'); await page.click('[data-testid=mask-heart]'); await closePanel();
  // Video-Clip aus „Meine“ (WebM): Rückwärts + Bullet-Time, Ton trennen
  let webm = null;
  for (let i = 0; i < await vclips.count(); i++) if (/clip/i.test(await vclips.nth(i).innerText())) webm = vclips.nth(i);
  await selectClip(webm);
  const savedEarly = async () => { await sleep(1300); return page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => b.updatedAt - a.updatedAt)[0].data); }; })); };
  await tool('clip-speed'); await page.click('[data-testid=reverse]'); await page.click('[data-testid=curve-custom]');
  {
    await page.waitForSelector('[data-testid=speed-pts]');
    await page.click('[data-testid=speed-pt-add]');
    const p1 = await page.locator('[data-testid=speed-pt-1]').boundingBox();
    const sv = await page.locator('[data-testid=speed-pts] svg').boundingBox();
    await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2); await page.mouse.down();
    await page.mouse.move(p1.x + p1.width / 2, sv.y + sv.height * 0.12, { steps: 6 }); await page.mouse.up();
    const pdS = await savedEarly();
    const wc = pdS.clips.find((c) => c.speedCurve === 'custom');
    wc?.speedPts?.length === 5 && wc.speedPts[1] > 3 ? ok(`Eigene Tempo-Keyframes: ${wc.speedPts.join(' · ')}×`) : fail('Tempo-Punkte ' + JSON.stringify(wc && { c: wc.speedCurve, p: wc.speedPts }));
  }
  await page.click('[data-testid=curve-bullet]'); await closePanel();
  const sfxBefore = await page.locator('[data-testid=clip-sfx]').count();
  await tool('clip-audio'); await page.click('[data-testid=detach-audio]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=clip-sfx]').length > n, sfxBefore, { timeout: 20000 });
  await closePanel();
  ok('Effekt VHS, Keyframe + Größe, Herz-Maske, Rückwärts, Bullet-Time, Ton getrennt');
  await selectClip(page.locator('[data-testid=clip-overlay]').first());
  await tool('clip-chroma'); await page.click('[data-testid=chroma-green]'); await closePanel();
  await selectClip(page.locator('[data-testid=clip-voice]').first());
  await tool('clip-voice');
  // Restaurierung: Übersteuerung prüfen, Wind + Hall + Abrunden mit anwenden
  await page.click('[data-testid=restore-check]');
  await page.waitForSelector('[data-testid=restore-clipinfo]', { timeout: 20000 });
  const clipInfo = await page.locator('[data-testid=restore-clipinfo]').innerText();
  await page.check('[data-testid=restore-wind]'); await page.check('[data-testid=restore-dereverb]'); await page.check('[data-testid=restore-declip]');
  await page.click('[data-testid=vfx-radio]'); await page.click('[data-testid=vfx-apply]');
  await page.waitForFunction(() => /Stimme bearbeitet/.test(document.body.innerText), null, { timeout: 60000 });
  await closePanel();
  /dBFS/.test(clipInfo) ? ok(`Audio-Restaurierung (Wind, Hall, Übersteuerung, Spektral-Rauschminderung) + Radio-Stimme · Prüfung: ${clipInfo}`) : fail('Restaurierung ' + clipInfo);
  ok('Chroma Key angewendet');
  const txtBefore = await page.locator('[data-testid=clip-text]').count();
  await openPanel('edit'); await page.click('[data-testid=tile-templates]'); await page.click('[data-testid=tpl-mystery]');
  await sleep(500);
  const txtAfter = await page.locator('[data-testid=clip-text]').count();
  txtAfter >= txtBefore + 5 ? ok(`Vorlage „Mystery“ eingefügt (+${txtAfter - txtBefore} Texte)`) : fail(`Vorlage: ${txtBefore} → ${txtAfter}`);
  await closePanel();
  step('Editor: Zuschneiden, Spiegeln, Drehen, Standbild, Kopieren/Einfügen, Gruppe, Format');
  // Gespeicherten Projektstand direkt aus IndexedDB lesen (Autosave nach 0,8 s)
  const saved = savedEarly;
  await selectClip(vclips.nth(1));
  await tool('clip-crop');
  await page.click('[data-testid=flip-x]'); await page.click('[data-testid=rotate90]'); await page.click('[data-testid=crop-1\\:1]');
  await closePanel();
  let pd = await saved();
  const cropped = pd.clips.find((c) => c.flipX);
  cropped && cropped.crop && cropped.transform?.rotation === 90 ? ok(`Spiegeln, 90° drehen, Zuschnitt 1:1 (l=${cropped.crop.l.toFixed(2)}, t=${cropped.crop.t.toFixed(2)})`) : fail('Zuschneiden/Spiegeln: ' + JSON.stringify(cropped && { crop: cropped.crop, tr: cropped.transform }));
  // Standbild auf dem WebM-Clip
  await selectClip(webm);
  const mainBefore = pd.clips.filter((c) => c.track === 'video').length;
  await tool('freeze');
  pd = await saved();
  const fr = pd.clips.find((c) => c.freeze);
  fr && fr.duration === 3 && pd.clips.filter((c) => c.track === 'video').length >= mainBefore + 1 ? ok('Standbild (3 s) eingefügt') : fail('Standbild fehlt');
  // Kopieren + Einfügen
  await selectClip(page.locator('[data-testid=clip-overlay]').first());
  await tool('copy');
  const ovBefore = await page.locator('[data-testid=clip-overlay]').count();
  await openPanel('edit'); await page.click('[data-testid=tile-paste]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=clip-overlay]').length === n + 1, ovBefore);
  ok('Kopieren + Einfügen');
  await closePanel();
  // Gruppe: eingefügtes Overlay mit überlappenden Clips verbinden
  await tool('group');
  await page.waitForFunction(() => /gruppiert|Keine überlappenden/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
  pd = await saved();
  const grp = pd.clips.filter((c) => c.group);
  grp.length >= 2 && new Set(grp.map((c) => c.group)).size === 1 ? ok(`Gruppe aus ${grp.length} Clips`) : fail('Gruppieren: ' + grp.length);
  await tool('layer-front');
  // Format 16:9 → Vorschau im Querformat, dann zurück
  await openPanel('edit'); await page.click('[data-testid=tile-project]');
  await page.click('[data-testid=aspect-16\\:9]');
  await sleep(400);
  const box = await page.locator('[data-testid=preview-canvas]').boundingBox();
  const cdim = await page.locator('[data-testid=preview-canvas]').evaluate((c) => [c.width, c.height]);
  box.width > box.height && cdim[0] === 1280 && cdim[1] === 720 ? ok(`Format 16:9: Vorschau ${Math.round(box.width)}×${Math.round(box.height)}, Renderer ${cdim.join('×')}`) : fail(`16:9-Vorschau ${box.width}×${box.height}, ${cdim}`);
  const [frameDl] = await Promise.all([page.waitForEvent('download'), (async () => { await closePanel(); await openPanel('edit'); await page.click('[data-testid=tile-frame]'); })()]);
  await frameDl.saveAs(out + `${DEVICE}-frame.png`);
  const dims = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out + `${DEVICE}-frame.png`]).toString().trim();
  dims === '1920,1080' ? ok('Einzelbild als PNG 1920×1080 gespeichert') : fail('Einzelbild ' + dims);
  await page.screenshot({ path: out + `${DEVICE}-landscape.png` });
  await closePanel(); await openPanel('edit'); await page.click('[data-testid=tile-project]');
  await page.click('[data-testid=aspect-9\\:16]');
  await closePanel();

  step('Griffe in der Vorschau: Größe, Drehen, Zuschneiden, Keyframes');
  {
    const tErr0 = pageErrors.length;
    await page.keyboard.press('Home');
    await selectClip(page.locator('[data-testid=clip-overlay]').first());
    const ovId = await page.locator('[data-testid=clip-overlay]').first().getAttribute('data-clip');
    // Abspielkopf in den Overlay-Clip
    const ovc = (await saved()).clips.find((c) => c.id === ovId);
    await page.keyboard.press('Home');
    for (let i = 0; i < Math.floor(ovc.start); i++) await page.keyboard.press('Shift+ArrowRight');
    for (let i = 0; i < Math.round((ovc.start - Math.floor(ovc.start)) * 30) + 9; i++) await page.keyboard.press('ArrowRight');
    await page.waitForSelector('[data-testid=transform-overlay]', { timeout: 5000 }).catch(async (e) => {
      const tl = await page.locator('[data-testid=timeline]').evaluate((el) => +el.dataset.time).catch(() => -1);
      console.log('   [diag]', JSON.stringify({ ovc: { s: ovc.start, d: ovc.duration, tr: ovc.track, text: !!ovc.text, k: Object.keys(ovc) }, tl, back: await page.locator('[data-testid=tool-back]').isVisible() }));
      await page.screenshot({ path: out + `${DEVICE}-tf-fail.png` });
      throw e;
    });
    const before = JSON.stringify((await saved()).clips.find((c) => c.id === ovId));
    const cur = () => saved().then((d) => d.clips.find((c) => c.id === ovId));
    const dragBy = async (sel, dx, dy) => { const b = await page.locator(sel).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await page.mouse.move(x + dx, y + dy, { steps: 3 }); await page.mouse.up(); await sleep(200); };
    const s0 = (await cur()).transform?.scale ?? 1;
    await dragBy('[data-testid=tf-scale-3]', 30, 30);
    let c1 = await cur();
    (c1.transform?.scale ?? 1) > s0 ? ok(`Ecke ziehen vergrößert (${s0} → ${c1.transform.scale})`) : fail('Größe ' + JSON.stringify(c1.transform));
    await dragBy('[data-testid=tf-rotate]', 60, 0);
    c1 = await cur();
    Math.abs(c1.transform?.rotation ?? 0) > 5 ? ok(`Drehknopf dreht (${c1.transform.rotation}°)`) : fail('Drehen ' + JSON.stringify(c1.transform));
    await page.screenshot({ path: out + `${DEVICE}-transform.png` });
    await page.click('[data-testid=kf-set]');
    c1 = await cur();
    c1.keyframes?.length === 1 && c1.keyframes[0].ease === 'smooth' ? ok('◆ Keyframe gesetzt (weiche Kurve)') : fail('Keyframe ' + JSON.stringify(c1.keyframes));
    for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
    await dragBy('[data-testid=tf-scale-3]', -25, -25);
    c1 = await cur();
    c1.keyframes?.length === 2 && c1.keyframes[1].scale < c1.keyframes[0].scale ? ok('Zweiter Punkt durch Ziehen an anderer Stelle → Animation') : fail('Keyframe 2 ' + JSON.stringify(c1.keyframes));
    await page.click('[data-testid=kf-prev]'); await sleep(200);
    (await page.locator('[data-testid=kf-del]').count()) ? ok('◀ springt zum vorigen Keyframe') : fail('Keyframe-Sprung');
    await page.click('[data-testid=tf-crop]');
    await dragBy('[data-testid=tf-crop-l]', 25, 0);
    c1 = await cur();
    (c1.crop?.l ?? 0) > 0.02 ? ok(`Zuschneiden an der Kante (links ${(c1.crop.l * 100).toFixed(0)} %)`) : fail('Zuschneiden ' + JSON.stringify(c1.crop));
    await page.screenshot({ path: out + `${DEVICE}-crop.png` });
    await page.click('[data-testid=tf-crop]');
    let n = 0;
    for (; n < 10 && JSON.stringify(await cur()) !== before; n++) { await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await sleep(150); }
    JSON.stringify(await cur()) === before ? ok(`Alles rückgängig (${n} Schritte)`) : fail('Rückgängig der Griffe');
    pageErrors.length === tErr0 ? ok('Griffe ohne Fehler') : fail('Fehler: ' + pageErrors.slice(tErr0).join(' | '));
    await page.keyboard.press('Home');
  }

  step('Klang: Equalizer, Hall, Echo, Verzerrung, Stereo/Mono, Lautstärke-Verlauf');
  const errsBefore = pageErrors.length;
  await selectClip(page.locator('[data-testid=clip-voice]').first());
  await tool('clip-audiofx');
  await page.click('[data-testid=afx-cave]');
  await page.locator('[data-testid=eq-2]').fill('6');
  await page.locator('[data-testid=afx-dist]').fill('0.3');
  await closePanel();
  await selectClip(page.locator('[data-testid=clip-music]').first());
  await tool('clip-audiofx');
  await page.click('[data-testid=afx-mono]');
  await page.locator('[data-testid=afx-pan]').fill('-1');
  await page.locator('[data-testid=afx-bass]').fill('8');
  await closePanel();
  await page.keyboard.press('Home');
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
  await tool('clip-volume');
  await page.click('[data-testid=volkey-add]');
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowRight');
  await page.click('[data-testid=volkey-add]');
  await page.locator('[data-testid=volkey-1]').fill('0.2');
  await closePanel();
  pd = await saved();
  const voiceFx = pd.clips.find((c) => c.track === 'voice')?.audioFx;
  const musicClip = pd.clips.find((c) => c.track === 'music');
  voiceFx?.reverb?.mix > 0 && voiceFx?.echo?.mix > 0 && voiceFx?.eq?.[2] === 6 && voiceFx?.distortion === 0.3 ? ok('Stimme: Höhle + EQ + Verzerrung gespeichert') : fail('Stimme-FX ' + JSON.stringify(voiceFx));
  musicClip?.audioFx?.mono && musicClip.audioFx.pan === -1 && musicClip.audioFx.bass === 8 && musicClip.volumeKeys?.length === 2 && musicClip.volumeKeys[1].v === 0.2
    ? ok('Musik: Mono, ganz links, Bass +8 dB, Lautstärke-Verlauf (2 Punkte)') : fail('Musik-FX ' + JSON.stringify({ fx: musicClip?.audioFx, k: musicClip?.volumeKeys }));
  // Abspielen mit allen Effekten – darf keinen Fehler werfen
  await page.locator('[data-testid=tool-back]').click();
  await page.keyboard.press('Home');
  await page.click('[data-testid=play]'); await sleep(1500); await page.click('[data-testid=play]');
  pageErrors.length === errsBefore ? ok('Wiedergabe mit Klang-Effekten ohne Fehler') : fail('Fehler bei Wiedergabe: ' + pageErrors.slice(errsBefore).join(' | '));

  step('Looks (LUT), Lauftext, Text-Animationen, Vorlagen-Kategorien, Effekt-Tempo, Übergangs-Bewegung');
  await selectClip(vclips.nth(0));
  await tool('clip-filter');
  await page.click('[data-testid=lut-teal-orange]');
  await page.setInputFiles('[data-testid=lut-input]', fx('warm.cube'));
  await page.waitForFunction(() => document.body.innerText.includes('LUT „Warm Test“ geladen'), null, { timeout: 10000 });
  await page.locator('[data-testid=lut-mix]').fill('0.6');
  await closePanel();
  await selectClip(vclips.nth(2));
  await tool('clip-effect'); await page.locator('[data-testid=fx-speed]').fill('2.5'); await closePanel();
  await tool('clip-transition'); await page.click('[data-testid=ease-bounce]'); await closePanel();
  await selectClip(page.locator('[data-testid=clip-text]').first());
  await tool('clip-anim');
  await page.click('[data-testid=anim-in-bounce]');
  await page.click('[data-testid=loop-marquee]');
  await page.locator('[data-testid=loop-speed]').fill('2');
  await closePanel();
  pd = await saved();
  const lutClip = pd.clips.find((c) => c.lut);
  const mq = pd.clips.find((c) => c.text?.loop === 'marquee');
  const fxc = pd.clips.find((c) => c.effectSpeed === 2.5);
  const easeC = pd.clips.find((c) => c.transitionIn?.ease === 'bounce');
  lutClip?.lut?.startsWith('lut-') && lutClip.lutIntensity === 0.6 ? ok('Eigene .cube-LUT importiert und angewendet (60 %)') : fail('LUT ' + JSON.stringify(lutClip && { l: lutClip.lut, m: lutClip.lutIntensity }));
  mq && mq.text.animIn === 'bounce' && mq.text.loopSpeed === 2 ? ok('Lauftext (Tempo 2×) + Hüpfen') : fail('Lauftext');
  fxc && easeC ? ok('Effekt-Tempo 2,5× und federnder Übergang') : fail('Effekt-Tempo/Übergang');
  // Lauftext bewegt sich in der Vorschau
  await page.locator('[data-testid=tool-back]').click();
  const mqStart = mq.start;
  const shotAt = async (t) => { await page.keyboard.press('Home'); for (let i = 0; i < Math.round(t * 30); i++) await page.keyboard.press('ArrowRight'); await sleep(350); return (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64'); };
  const s1 = await shotAt(mqStart + 0.6), s2 = await shotAt(mqStart + 1.2);
  s1 !== s2 ? ok('Lauftext bewegt sich in der Vorschau') : fail('Lauftext steht still');
  await openPanel('edit'); await page.click('[data-testid=tile-templates]');
  await page.click('[data-testid="tplcat-Werbung & Business"]');
  const visibleTpl = await page.locator('[data-testid^=tpl-]').count();
  await page.click('[data-testid=tpl-sale]');
  await sleep(500);
  pd = await saved();
  visibleTpl >= 2 && visibleTpl < 10 && pd.clips.filter((c) => c.text?.loop === 'marquee').length >= 2 ? ok(`Vorlagen-Kategorie „Werbung & Business“ (${visibleTpl} Vorlagen), Sale-Vorlage mit Lauftext eingefügt`) : fail('Vorlagen-Kategorie ' + visibleTpl);
  await closePanel();

  step('Eigener Übergang (Luma-Maske) und erzeugter Look');
  pd = await saved();
  const trClip = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start).find((c) => c.transitionIn);
  await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${trClip.id}"]`));
  await tool('clip-transition');
  await page.locator('[data-testid=luma-thumb]').nth(3).click();
  await page.locator('[data-testid=luma-soft]').fill('0.2');
  await closePanel();
  await tool('clip-filter');
  await page.locator('[data-testid^=lutgroup-]').filter({ hasText: 'Teal' }).click();
  await page.locator('[data-testid^=lut-look-]').first().click();
  await closePanel();
  pd = await saved();
  const lumaC = pd.clips.find((c) => c.id === trClip.id);
  lumaC.transitionIn?.type === 'luma' && lumaC.transitionIn.mask && lumaC.transitionIn.softness === 0.2 && lumaC.lut?.startsWith('look-') ? ok(`Luma-Übergang (${lumaC.transitionIn.mask}) + Look ${lumaC.lut}`) : fail('Luma/Look: ' + JSON.stringify({ tr: lumaC.transitionIn, lut: lumaC.lut }));
  // Mitte des Übergangs: Vorschau zeigt Bild (keine Fehler, nicht schwarz)
  await page.locator('[data-testid=tool-back]').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < Math.round(lumaC.start * 30); i++) await page.keyboard.press('ArrowRight');
  await sleep(900);
  const lumaShot = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
  const lumaLum = await page.evaluate(async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const t = document.createElement('canvas'); t.width = 36; t.height = 64; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 36, 64); const d = g.getImageData(0, 0, 36, 64).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; }, lumaShot);
  lumaLum > 10 ? ok(`Vorschau im Luma-Übergang sichtbar (Helligkeit ${Math.round(lumaLum)})`) : fail('Luma-Übergang schwarz');
  await page.screenshot({ path: out + `${DEVICE}-luma.png` });

  step('KI: Szenen, Stille, Auto-Farbe, Bewegung verfolgen, Person freistellen, Beat-Sync');
  const aiErr0 = pageErrors.length;
  const waitToast = (re) => page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), re.source, { timeout: 60000 });
  // Testdateien: Video mit Szenenwechsel + Ton mit 1,5 s Pause
  await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
  await page.keyboard.press('End');
  await openPanel('library');
  await page.click('[data-testid=tab-user]');
  await page.setInputFiles('[data-testid=user-file-input]', [fx('scenes.webm'), fx('pause.wav')]);
  const scenesAdd = page.locator('[data-testid=add-asset][title^=scenes]');
  await scenesAdd.first().waitFor({ timeout: 30000 });
  await scenesAdd.first().click();
  // Importierter Ton landet unter Audio → „Musik“
  await closePanel();
  await openPanel('audio');
  await page.click('[data-testid=tab-music]');
  await page.fill('[data-testid=lib-search]', 'pause');
  const pauseAdd = page.locator('[data-testid=audio-row]', { hasText: 'pause' }).locator('[data-testid=add-asset]');
  await pauseAdd.first().waitFor({ timeout: 30000 });
  await pauseAdd.first().click();
  await page.fill('[data-testid=lib-search]', '');
  await closePanel();
  pd = await saved();
  const scenesId = pd.clips.find((c) => c.track === 'video' && c.duration > 3.9 && c.duration < 4.1 && !c.freeze)?.assetId;
  const pauseId = pd.clips.find((c) => c.track !== 'video' && Math.abs(c.duration - 3.5) < 0.1)?.assetId;
  scenesId && pauseId ? ok('Testvideo + Pausen-Ton hinzugefügt') : fail('Testdateien fehlen ' + JSON.stringify(pd.clips.map((c) => [c.track, c.duration])));
  // 1) Szenen teilen
  const scenesClip = () => page.locator('[data-testid=clip-video]', { hasText: 'scenes' }).first();
  await selectClip(scenesClip());
  await tool('clip-ai'); await page.click('[data-testid=ai-scenes]');
  await waitToast(/Szenenwechsel|Keine Szenenwechsel/);
  await closePanel();
  pd = await saved();
  const sc = pd.clips.filter((c) => c.assetId === scenesId).sort((a, b) => a.start - b.start);
  sc.length === 2 && Math.abs(sc[0].duration - 2) < 0.3 ? ok(`Szenen erkannt: geteilt bei ${sc[0].duration.toFixed(2)} s`) : fail('Szenen: ' + JSON.stringify(sc.map((c) => [c.start, c.duration])));
  // 2) Stille entfernen
  await selectClip(page.locator('[data-testid^=clip-]', { hasText: 'pause' }).first());
  await tool('clip-ai'); await page.click('[data-testid=ai-silence]');
  await waitToast(/Stille entfernt|Keine Pausen/);
  await closePanel();
  pd = await saved();
  const pz = pd.clips.filter((c) => c.assetId === pauseId);
  const pauseTotal = pz.reduce((a, c) => a + c.duration, 0);
  pz.length === 2 && pauseTotal > 1.9 && pauseTotal < 2.8 ? ok(`Stille entfernt: 2 Teile, ${pauseTotal.toFixed(2)} s statt 3,5 s`) : fail('Stille: ' + JSON.stringify(pz.map((c) => [c.inPoint, c.duration])));
  // 3) Auto-Farbe
  await selectClip(vclips.nth(0));
  await tool('clip-ai'); await page.click('[data-testid=ai-autocolor]');
  await waitToast(/Farben automatisch korrigiert/);
  await closePanel();
  pd = await saved();
  const ac = pd.clips.filter((c) => c.adjust);
  ac.length >= 1 ? ok('Auto-Farbe: ' + JSON.stringify(ac[0].adjust)) : fail('Auto-Farbe fehlt');
  // 4) Bewegung verfolgen: Overlay in die Bildmitte über das Szenen-Video legen
  const sc0 = pd.clips.filter((c) => c.assetId === scenesId).sort((a, b) => a.start - b.start)[0];
  await page.keyboard.press('Home');
  for (let i = 0; i < Math.round((sc0.start + 0.05) * 30); i++) await page.keyboard.press('ArrowRight');
  const ovBefore2 = pd.clips.filter((c) => c.track === 'overlay').map((c) => c.id);
  await openPanel('library'); await page.click('[data-testid=tab-overlay]');
  await page.locator('[data-testid=thumb][data-kind=image] [data-testid=add-asset]').first().click();
  await closePanel();
  pd = await saved();
  const ov = pd.clips.find((c) => c.track === 'overlay' && !ovBefore2.includes(c.id));
  await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${ov.id}"]`));
  await tool('clip-ai'); await page.click('[data-testid=ai-track]');
  await waitToast(/Verfolgt: \d+/);
  pd = await saved();
  const kf = pd.clips.find((c) => c.id === ov.id)?.keyframes ?? [];
  const k0 = kf[0], kl = kf[kf.length - 1];
  kf.length >= 8 && kl.x - k0.x > 0.05 && Math.abs(kl.y - k0.y) < 0.03 ? ok(`Bewegung verfolgt: ${kf.length} Punkte, x ${k0.x.toFixed(3)} → ${kl.x.toFixed(3)} (Kästchen läuft nach rechts)`) : fail('Tracking: ' + JSON.stringify(kf.map((k) => [k.t, k.x, k.y])));
  // 5) Person freistellen (MediaPipe lädt lokal; Overlay ohne Person wird ausgeblendet)
  const cutBefore = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
  await page.click('[data-testid=ai-cutout-on]');
  await closePanel();
  let changed = false;
  for (let i = 0; i < 20 && !changed; i++) { await sleep(500); changed = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64') !== cutBefore; }
  pd = await saved();
  pd.clips.find((c) => c.id === ov.id)?.cutout && changed ? ok('Person freistellen: Modell lokal geladen, Maske angewendet') : fail('Freistellen: Vorschau unverändert');
  // 6) Beat-Sync auf die Musik
  await selectClip(page.locator('[data-testid=clip-music]').filter({ hasNotText: 'pause' }).first());
  await tool('clip-ai'); await page.click('[data-testid=ai-beat-1]');
  await waitToast(/Im Takt geschnitten|Kein klarer Takt/);
  const beatMsg = await page.evaluate(() => (document.body.innerText.match(/Im Takt geschnitten \(\d+ BPM\)|Kein klarer Takt[^\n]*/) || [''])[0]);
  await closePanel();
  beatMsg.startsWith('Im Takt') ? ok('Beat-Sync: ' + beatMsg) : fail('Beat-Sync: ' + beatMsg);
  // 7) Audio DNA: Song analysieren, Musik kürzen (Vorschau → übernehmen), Effekte am Drop
  {
    const musicSel = page.locator('[data-testid=clip-music]').filter({ hasNotText: 'pause' }).first();
    const mid = await musicSel.getAttribute('data-clip');
    await selectClip(musicSel);
    await tool('clip-ai'); await page.click('[data-testid=dna-analyze]');
    await page.waitForSelector('[data-testid=dna-result]', { timeout: 30000 });
    const secs = await page.locator('[data-testid^=dna-sec-]').count();
    const summ = await page.locator('[data-testid=dna-summary]').innerText();
    secs >= 1 ? ok(`Audio DNA: ${secs} Abschnitt(e) – ${(await page.locator('[data-testid^=dna-sec-]').allInnerTexts()).join(' · ')} (${summ.split(' · weißer')[0]})`) : fail('Audio DNA: keine Abschnitte');
    const fitBtn = page.locator('[data-testid^=dna-fit-]').first();
    if (await fitBtn.count()) {
      const label = await fitBtn.innerText();
      const before = (await saved()).clips.find((c) => c.id === mid);
      await fitBtn.click();
      await page.waitForSelector('[data-testid=plan-bar]', { timeout: 15000 });
      const still = (await saved()).clips.find((c) => c.id === mid);
      still.duration === before.duration ? ok('Kürzen erscheint erst als Vorschau (Projekt unverändert)') : fail('Kürzen ohne Vorschau');
      await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
      await page.waitForTimeout(1500);
      const after = (await saved()).clips.find((c) => c.id === mid);
      const want = parseFloat(label.match(/\d+/)[0]);
      after.duration <= want + 0.6 && after.duration < before.duration ? ok(`Musik gekürzt (${label}): ${before.duration.toFixed(1)} s → ${after.duration.toFixed(1)} s, ab ${after.inPoint.toFixed(1)} s, Ausblenden ${after.fadeOut} s – Datei unverändert`) : fail(`Kürzen: ${JSON.stringify({ before: before.duration, after: after.duration, label })}`);
    } else ok('Song kürzer als 15 s – Kürzen nicht nötig');
    if (await page.locator('[data-testid=dna-sfx]').count() === 0) { await selectClip(page.locator(`[data-clip="${mid}"]`)); await tool('clip-ai'); await page.click('[data-testid=dna-analyze]'); await page.waitForSelector('[data-testid=dna-result]'); }
    await page.click('[data-testid=dna-sfx]');
    const r = await Promise.race([
      page.waitForSelector('[data-testid=plan-bar]', { timeout: 15000 }).then(() => 'plan', () => null),
      waitToast(/Keine Abschnittswechsel|Keine Riser|schon da/).then(() => 'msg', () => null),
    ]);
    if (r === 'plan') {
      const n = await page.locator('[data-testid=plan-bar] .text-xs.text-slate-400').first().innerText();
      await page.click('[data-testid=plan-discard]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
      ok(`Effekte am Drop: Vorschau (${n}), verworfen`);
    } else ok('Effekte am Drop: ehrliche Meldung – ' + (await page.evaluate(() => (document.body.innerText.match(/Keine Abschnittswechsel[^\n]*|Keine Riser[^\n]*|Passende Effekte sind schon da/) || [''])[0])));
    await closePanel();
  }
  pageErrors.length === aiErr0 ? ok('KI-Werkzeuge ohne Fehler') : fail('Fehler: ' + pageErrors.slice(aiErr0).join(' | '));

  step('Profi-Timeline: Spuren, Sperren, Ausblenden, Mehrfachauswahl, Ripple, Slip, Roll, Marker, In/Out');
  await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
  // Neue Overlay-Spur
  await page.locator('[data-testid=track-overlay-0]').click();
  await page.click('[data-testid=tm-add]');
  await page.waitForSelector('[data-testid=track-overlay-1]');
  // Text-Spur 1 sperren → Clip darauf lässt sich nicht auswählen
  const textRow = page.locator('[data-row^="text:"]').filter({ has: page.locator('[data-testid=clip-text]') }).first();
  const textKey = await textRow.getAttribute('data-row');
  await page.locator(`[data-testid=track-${textKey.replace(':', '-')}]`).click();
  await page.click('[data-testid=tm-lock]');
  await tapClip(textRow.locator('[data-testid=clip-text]').first());
  const lockedSel = await page.locator('[data-testid=tool-back]').isVisible();
  await page.locator(`[data-testid=track-${textKey.replace(':', '-')}]`).click();
  await page.click('[data-testid=tm-lock]');
  // Overlay-Spur 1 ausblenden
  await page.locator('[data-testid=track-overlay-0]').click();
  await page.click('[data-testid=tm-hide]');
  pd = await saved();
  pd.laneCount?.overlay >= 2 && !lockedSel && pd.tracks?.['overlay:0']?.hidden && !pd.tracks?.[textKey]?.locked
    ? ok(`Overlay-Spur hinzugefügt, ${textKey} gesperrt (Clip nicht wählbar) und wieder entsperrt, Overlay 1 ausgeblendet`) : fail('Spuren: ' + JSON.stringify({ lc: pd.laneCount, tr: pd.tracks, lockedSel }));
  await page.locator('[data-testid=track-overlay-0]').click();
  await page.click('[data-testid=tm-hide]');
  // Mehrfachauswahl + Löschen mit Lücke schließen
  const sfxBefore3 = pd.clips.filter((c) => c.track === 'sfx').length;
  await page.click('[data-testid=multi-toggle]');
  const sfxClips = page.locator('[data-testid=clip-sfx]');
  await tapClip(sfxClips.nth(0)); await tapClip(sfxClips.nth(1));
  const mc = await page.locator('[data-testid=multi-count]').innerText();
  await page.click('[data-testid=multi-ripple]');
  await page.click('[data-testid=multi-toggle]');
  pd = await saved();
  mc.startsWith('2') && pd.clips.filter((c) => c.track === 'sfx').length === sfxBefore3 - 2 ? ok('Mehrfachauswahl (2) + Löschen mit Lücke schließen') : fail(`Mehrfachauswahl: ${mc}, ${sfxBefore3} → ${pd.clips.filter((c) => c.track === 'sfx').length}`);
  // Slip: Inhalt des Szenen-Videos verschieben, Position bleibt
  const mains = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
  const slipC = mains.find((c) => c.assetId === scenesId && c.inPoint > 0.5) ?? mains.find((c) => c.assetId === scenesId);
  await page.click('[data-testid=tool-mode-slip]');
  const slipLoc = page.locator(`[data-testid^="clip-"][data-clip="${slipC.id}"]`);
  await slipLoc.scrollIntoViewIfNeeded();
  let p0 = await center(slipLoc);
  await page.mouse.move(p0.x, p0.y); await page.mouse.down(); await page.mouse.move(p0.x + 20, p0.y, { steps: 6 }); await page.mouse.move(p0.x + 40, p0.y, { steps: 6 }); await page.mouse.up();
  pd = await saved();
  const slipped = pd.clips.find((c) => c.id === slipC.id);
  Math.abs(slipped.start - slipC.start) < 0.01 && Math.abs(slipped.duration - slipC.duration) < 0.01 && Math.abs(slipped.inPoint - slipC.inPoint) > 0.05 ? ok(`Slip: Ausschnitt ${slipC.inPoint.toFixed(2)} → ${slipped.inPoint.toFixed(2)} s, Position gleich`) : fail('Slip ' + JSON.stringify({ vor: slipC, nach: slipped }));
  // Roll: Schnitt zwischen zwei Hauptspur-Clips verschieben
  const rA = mains.find((c, i) => i < mains.length - 1 && !c.freeze && pd.clips.find((x) => x.id === c.id)); const rB = mains.at(mains.indexOf(rA) + 1);
  await page.click('[data-testid=tool-mode-select]');
  await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${rA.id}"]`));
  await page.click('[data-testid=tool-mode-roll]');
  const hr = page.locator(`[data-testid^="clip-"][data-clip="${rA.id}"] [data-testid=handle-r]`);
  await hr.scrollIntoViewIfNeeded();
  const hb = await hr.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down(); await page.mouse.move(hb.x + hb.width / 2 - 25, hb.y + hb.height / 2, { steps: 8 }); await page.mouse.up();
  await page.click('[data-testid=tool-mode-select]');
  pd = await saved();
  const nA = pd.clips.find((c) => c.id === rA.id), nB = pd.clips.find((c) => c.id === rB.id);
  const sumBefore = rA.duration + rB.duration, sumAfter = nA.duration + nB.duration;
  Math.abs(sumBefore - sumAfter) < 0.02 && nA.duration < rA.duration - 0.05 && Math.abs(nB.start - (nA.start + nA.duration)) < 0.02 ? ok(`Roll: Schnitt verschoben (${rA.duration.toFixed(2)} → ${nA.duration.toFixed(2)} s), Gesamtlänge gleich`) : fail('Roll ' + JSON.stringify({ rA, rB, nA, nB }));
  // Marker, In/Out, Tastenkürzel
  await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
  await page.keyboard.press('Home');
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
  await page.click('[data-testid=add-marker]');
  await page.click('[data-testid=set-in]');
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('m');
  await page.keyboard.press('o');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  const tAfterJump = +(await page.locator('[data-testid=timeline]').getAttribute('data-time'));
  pd = await saved();
  pd.markers?.length === 2 && Math.abs(pd.range?.in - 1) < 0.05 && Math.abs(pd.range?.out - 3) < 0.05 && (await page.locator('[data-testid=marker]').count()) === 2 && (await page.locator('[data-testid=range]').count()) === 1 && tAfterJump > 0
    ? ok(`Marker (2), In 1,0 s / Out 3,0 s, ↓ springt zum nächsten Punkt (${tAfterJump.toFixed(2)} s)`) : fail('Marker/In/Out ' + JSON.stringify({ m: pd.markers, r: pd.range, tAfterJump }));
  await page.click('[data-testid=export]');
  await page.click('[data-testid=export-advanced]');
  const rangeBox = await page.locator('[data-testid=export-range]').count();
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
  rangeBox === 1 ? ok('Export bietet „Nur den Bereich In–Out“') : fail('Export-Bereich fehlt');
  await page.keyboard.press('Alt+x');

  step('Tastenkürzel frei belegen + Rechtsklick-Menü');
  await openPanel('edit'); await page.click('[data-testid=tile-keys]');
  await page.click('[data-testid=key-add-marker]');
  await page.waitForSelector('[data-testid=keys-recording]');
  await page.keyboard.press('q');
  const qBound = (await page.locator('[data-testid=key-marker]').innerText()).includes('Q');
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
  await closePanel();
  pd = await saved();
  const mBefore = pd.markers?.length ?? 0;
  await page.keyboard.press('Home'); for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('q');
  pd = await saved();
  qBound && (pd.markers?.length ?? 0) === mBefore + 1 ? ok('Marker auf Taste Q gelegt und benutzt') : fail(`Tastenbelegung: Q ${qBound}, Marker ${mBefore} → ${pd.markers?.length}`);
  await openPanel('edit'); await page.click('[data-testid=tile-keys]'); await page.click('[data-testid=keys-reset]');
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click(); await closePanel();
  const rc = page.locator('[data-testid=clip-video]').first();
  const rcp = await center(rc);
  await page.mouse.click(rcp.x, rcp.y, { button: 'right' });
  await page.waitForSelector('[data-testid=clip-menu]', { timeout: 3000 }).then(() => ok('Rechtsklick öffnet das Clip-Menü')).catch(() => fail('Kein Rechtsklick-Menü'));
  await page.mouse.click(5, 5);
  await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());

  step('Farbseite: Farbräder, Kurven, einzelne Farben, Auswahl mit Pipette, Messanzeigen, Vorher/Nachher, Farbe kopieren');
  {
    const colErr0 = pageErrors.length;
    // Mittlere Farbe der Vorschau (r, g, b)
    const rgbNow = async () => {
      await sleep(450);
      const b64 = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
      return page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 36; t.height = 64; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 36, 64); const d = g.getImageData(0, 0, 36, 64).data; const s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map((v) => v / (d.length / 4)); }, b64);
    };
    const canvasLit = (sel) => page.locator(sel).evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) n++; return n; });
    pd = await saved();
    const c0 = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start)[0];
    const c1 = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start)[1];
    const loc0 = page.locator(`[data-testid^="clip-"][data-clip="${c0.id}"]`);
    await page.keyboard.press('Home'); for (let i = 0; i < Math.round((c0.start + Math.min(0.5, c0.duration / 3)) * 30); i++) await page.keyboard.press('ArrowRight');
    await selectClip(loc0);
    await tool('clip-color');
    await page.waitForSelector('[data-testid=color-panel]');
    // F2: fertige Looks, Schritte an/aus, eigene Looks speichern/exportieren/importieren
    {
      const r0 = await rgbNow();
      await page.click('[data-testid=ctab-looks]');
      await page.click('[data-testid=look-kino]');
      pd = await saved();
      let lc = pd.clips.find((c) => c.id === c0.id);
      const r1 = await rgbNow();
      const dLook = Math.abs(r1[0] - r0[0]) + Math.abs(r1[1] - r0[1]) + Math.abs(r1[2] - r0[2]);
      lc.grade?.lift && lc.adjust?.contrast === 1.12 && dLook > 4 ? ok(`Look „Kino Teal & Orange“ angewendet, Vorschau ändert sich (Δ ${Math.round(dLook)})`) : fail('Look ' + JSON.stringify({ g: lc.grade, a: lc.adjust, dLook }));
      await page.click('[data-testid=step-raeder]');
      pd = await saved(); lc = pd.clips.find((c) => c.id === c0.id);
      const r2 = await rgbNow();
      const dStep = Math.abs(r2[0] - r1[0]) + Math.abs(r2[1] - r1[1]) + Math.abs(r2[2] - r1[2]);
      lc.grade?.bypass?.includes('raeder') && lc.grade?.lift && dStep > 1 ? ok(`Schritt „Farbräder“ ausgeschaltet: Einstellung bleibt, Vorschau ändert sich (Δ ${Math.round(dStep)})`) : fail('Bypass ' + JSON.stringify({ g: lc.grade, dStep }));
      await page.click('[data-testid=step-raeder]');
      pd = await saved(); lc = pd.clips.find((c) => c.id === c0.id);
      !lc.grade?.bypass ? ok('Schritt wieder eingeschaltet') : fail('Bypass an ' + JSON.stringify(lc.grade?.bypass));
      const n0 = await page.locator('[data-testid=look-mine]').count();
      await page.fill('[data-testid=look-name]', 'Testlook');
      await page.click('[data-testid=look-save]');
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid=look-mine]').length > n, n0);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('[data-testid=look-export]').first().click()]);
      const lf = JSON.parse(readFileSync(await dl.path(), 'utf8'));
      lf.type === 'easycut-look' && lf.name === 'Testlook' && lf.data.grade?.lift ? ok(`Eigener Look gespeichert und als Datei exportiert (${dl.suggestedFilename()})`) : fail('Look-Export ' + JSON.stringify(lf).slice(0, 200));
      lf.name = 'Importiert'; lf.data.adjust.exposure = 0.3;
      await page.setInputFiles('[data-testid=look-import-input]', { name: 'x.easycut-look.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(lf)) });
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=look-mine]')].some((e) => e.textContent.includes('Importiert')));
      await page.locator('[data-testid=look-mine]', { hasText: 'Importiert' }).click();
      pd = await saved(); lc = pd.clips.find((c) => c.id === c0.id);
      lc.adjust?.exposure === 0.3 ? ok('Look-Datei importiert und angewendet') : fail('Import ' + JSON.stringify(lc.adjust));
      await page.click('[data-testid=color-reset]');
    }
    // F3: Bereich (Power Window) + LUT-Studio
    {
      // Messfelder in Seitenkoordinaten: innen = links neben der Bereichsmitte, außen = oberer Bildrand
      const avg = async (clip) => {
        await sleep(450);
        const b64 = (await page.screenshot({ clip })).toString('base64');
        return page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = img.width; t.height = img.height; const g = t.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, t.width, t.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; }, b64);
      };
      const zones = async () => {
        await sleep(300);
        const cb = await page.locator('[data-testid=preview-canvas]').boundingBox();
        const hb = await page.locator('[data-testid=win-center]').boundingBox();
        const cx = hb.x + hb.width / 2, cy = hb.y + hb.height / 2;
        return { in: { x: cx - cb.width * 0.17, y: cy - 3, width: 6, height: 6 }, out: { x: cb.x + cb.width * 0.1, y: Math.max(cb.y, 0) + 4, width: cb.width * 0.8, height: Math.max(4, (cy - Math.max(cb.y, 0)) * 0.25) } };
      };
      const inside = async () => avg((await zones()).in), outside = async () => avg((await zones()).out);
      await page.click('[data-testid=ctab-fenster]');
      await page.click('[data-testid=win-rect]');
      await page.waitForSelector('[data-testid=win-overlay]');
      await page.click('[data-testid=ctab-basis]');
      await page.click('[data-testid=adj-exposure-val]'); await page.fill('[data-testid=adj-exposure-num]', '-1'); await page.keyboard.press('Enter');
      await page.click('[data-testid=ctab-fenster]');
      const in1 = await inside(), out1 = await outside();
      await page.locator('[data-testid=preview-canvas]').screenshot({ path: out + `${DEVICE}-window.png` });
      // Vergleich am selben Bild: Bereich aus (ganzes Bild dunkel) ↔ Bereich an ↔ umgekehrt
      await page.click('[data-testid=step-fenster]');
      const inA = await inside(), outA = await outside();
      await page.click('[data-testid=step-fenster]');
      await page.click('[data-testid=win-invert]');
      const in2 = await inside(), out2 = await outside();
      await page.click('[data-testid=win-invert]');
      Math.abs(in1 - inA) < 8 && out1 - outA > 15 ? ok(`Bereich Rechteck: Belichtung −1 nur innen (außen ${Math.round(out1)} statt ${Math.round(outA)} ohne Bereich)`) : fail(`Bereich: innen ${in1}/${inA}, außen ${out1}/${outA}`);
      in2 - in1 > 15 && Math.abs(out2 - outA) < 8 ? ok(`„Außen statt innen“: jetzt nur der Rand dunkler (innen ${Math.round(in2)}, außen ${Math.round(out2)})`) : fail(`Umkehren: innen ${in2}, außen ${out2} (dunkel ${outA})`);
      // Mitte in der Vorschau nach oben ziehen
      const hc = await page.locator('[data-testid=win-center]').boundingBox();
      const pvb = await page.locator('[data-testid=preview-canvas]').boundingBox();
      await page.mouse.move(hc.x + hc.width / 2, hc.y + hc.height / 2); await page.mouse.down();
      await page.mouse.move(hc.x + hc.width / 2, pvb.y + pvb.height * 0.25, { steps: 6 }); await page.mouse.up();
      pd = await saved();
      let wnd = pd.clips.find((c) => c.id === c0.id).grade?.window;
      wnd?.y < 0.35 ? ok(`Bereich in der Vorschau verschoben (Mitte y ${wnd.y.toFixed(2)})`) : fail('Bereich verschieben ' + JSON.stringify(wnd));
      await page.keyboard.press('Control+z');
      pd = await saved(); wnd = pd.clips.find((c) => c.id === c0.id).grade?.window;
      Math.abs(wnd.y - 0.5) < 0.01 ? ok('Verschieben mit einem Schritt rückgängig') : fail('Undo Bereich ' + wnd.y);
      await page.click('[data-testid=win-free]');
      await page.click('[data-testid=win-pt-add]');
      pd = await saved(); wnd = pd.clips.find((c) => c.id === c0.id).grade?.window;
      wnd.shape === 'free' && wnd.pts.length === 7 && (await page.locator('[data-testid=win-pt]').count()) === 7 ? ok('Freie Form mit 7 ziehbaren Punkten') : fail('Freie Form ' + JSON.stringify(wnd));
      await page.click('[data-testid=win-track]');
      await page.waitForFunction(() => /kein Video|Bereich folgt dem Objekt/.test(document.body.innerText), null, { timeout: 30000 })
        .then(async () => ok('Verfolgen: ' + ((await page.evaluate(() => document.body.innerText)).match(/[^\n]*(kein Video|Bereich folgt dem Objekt)[^\n]*/)?.[0] ?? '')), () => fail('Verfolgen ohne Rückmeldung'));
      await page.click('[data-testid=color-reset]');
      // echte Verfolgung im Szenen-Video (Kästchen läuft nach rechts)
      if (scenesId) {
        pd = await saved();
        const sv = pd.clips.filter((c) => c.assetId === scenesId && c.track === 'video').sort((a, b) => a.start - b.start)[0];
        await closePanel();
        await page.keyboard.press('Home'); for (let i = 0; i < Math.round((sv.start + 0.05) * 30); i++) await page.keyboard.press('ArrowRight');
        await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${sv.id}"]`));
        await tool('clip-color');
        await page.click('[data-testid=ctab-fenster]');
        await page.click('[data-testid=win-circle]');
        await page.click('[data-testid=win-track]');
        let tracked = null;
        for (let i = 0; i < 80 && !tracked; i++) { await sleep(500); pd = await saved(); const p = pd.clips.find((c) => c.id === sv.id).grade?.window?.path; if (p?.length > 3) tracked = p; }
        const k0 = tracked?.[0], kl = tracked?.[tracked.length - 1];
        tracked && kl.x - k0.x > 0.05 && Math.abs(kl.y - k0.y) < 0.05 ? ok(`Bereich folgt dem Objekt: ${tracked.length} Positionen, x ${k0.x.toFixed(2)} → ${kl.x.toFixed(2)}`) : fail('Bereich verfolgen ' + JSON.stringify(tracked?.slice(0, 3)));
        await page.click('[data-testid=color-reset]');
        await closePanel();
        await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${c0.id}"]`));
        await page.keyboard.press('Home'); for (let i = 0; i < Math.round((c0.start + Math.min(0.5, c0.duration / 3)) * 30); i++) await page.keyboard.press('ArrowRight');
        await tool('clip-color');
      } else fail('Kein Szenen-Video für die Verfolgung');
      // LUT-Studio: zwei LUTs übereinander, A/B, Verwalten
      await page.click('[data-testid=ctab-basis]');
      await page.click('[data-testid=lut-noir]');
      await page.click('[data-testid=lut-slot-2]');
      await page.click('[data-testid=lut-sunset]');
      await page.click('[data-testid=lut-slot-1]');
      await page.click('[data-testid=lut-teal-orange]');
      await page.click('[data-testid=lut-ab]');
      pd = await saved();
      let lc = pd.clips.find((c) => c.id === c0.id);
      lc.lut === 'noir' && lc.lut2 === 'sunset' ? ok('Zwei LUTs übereinander (Noir + Sonnenuntergang), A/B springt zurück zu Noir') : fail(`LUTs ${lc.lut} / ${lc.lut2}`);
      await page.click('[data-testid=lut-ab]');
      pd = await saved(); lc = pd.clips.find((c) => c.id === c0.id);
      lc.lut === 'teal-orange' ? ok('A/B wieder auf Teal & Orange') : fail('A/B zurück ' + lc.lut);
      await page.click('[data-testid="lutgroup-Eigene"]');
      await page.click('[data-testid=lut-manage]');
      if (await page.locator('[data-testid=lut-group]').count()) {
        page.once('dialog', (d) => d.accept('Kreuzfahrt'));
        await page.locator('[data-testid=lut-group]').first().click();
        await page.waitForSelector('[data-testid="lutgroup-Kreuzfahrt"]', { timeout: 5000 }).then(() => ok('Eigene LUT in Kategorie „Kreuzfahrt“ einsortiert'), () => fail('LUT-Kategorie'));
      } else fail('Keine eigene LUT zum Verwalten sichtbar');
      await page.click('[data-testid=lut-manage]');
      await page.click('[data-testid=color-reset]');
    }
    // F1: Profi-Regler mit Zahleneingabe, ⟲, neue Regler
    await page.click('[data-testid=ctab-basis]');
    const typeVal = async (id, v) => { await page.locator(`[data-testid=${id}-val]`).scrollIntoViewIfNeeded(); await page.click(`[data-testid=${id}-val]`); await page.fill(`[data-testid=${id}-num]`, v); await page.keyboard.press('Enter'); };
    const g0b = await rgbNow();
    await typeVal('grade-whites', '40'); await typeVal('grade-hue', '45'); await typeVal('adj-exposure', '-0.2');
    await page.locator('[data-testid=grade-sharpen]').fill('0.5');
    pd = await saved();
    let gr = pd.clips.find((c) => c.id === c0.id);
    const grOk = gr.grade?.whites === 0.4 && gr.grade?.hue === 0.25 && gr.grade?.sharpen === 0.5 && Math.abs((gr.adjust?.exposure ?? gr.grade?.exposure ?? 0) + 0.2) < 0.011;
    const g1b = await rgbNow();
    grOk ? ok(`Zahleneingabe: Weiß +40, Farbton +45°, Belichtung −0,2 EV, Schärfe 50 gespeichert · Vorschau ändert sich (${g0b.map(Math.round)} → ${g1b.map(Math.round)})`) : fail('Zahleneingabe ' + JSON.stringify({ g: gr.grade, a: gr.adjust }));
    await page.click('[data-testid=grade-whites-reset]');
    pd = await saved(); gr = pd.clips.find((c) => c.id === c0.id);
    !gr.grade?.whites && gr.grade?.hue === 0.25 ? ok('⟲ setzt nur „Weiß“ zurück') : fail('Reset Weiß ' + JSON.stringify(gr.grade));
    await page.keyboard.press('Control+z');
    pd = await saved(); gr = pd.clips.find((c) => c.id === c0.id);
    gr.grade?.whites === 0.4 ? ok('Rückgängig holt „Weiß“ zurück') : fail('Undo Weiß ' + JSON.stringify(gr.grade));
    await page.click('[data-testid=primary-reset]');
    pd = await saved(); gr = pd.clips.find((c) => c.id === c0.id);
    !gr.grade?.whites && !gr.grade?.hue && !gr.grade?.sharpen ? ok('„Grundkorrektur zurücksetzen“ leert alle Regler') : fail('Primary reset ' + JSON.stringify(gr.grade));
    await page.click('[data-testid=ctab-raeder]');
    await page.click('[data-testid=wheels-fine]');
    await page.click('[data-testid=wheel-lift-s-val]'); await page.fill('[data-testid=wheel-lift-s-num]', '50'); await page.keyboard.press('Enter');
    await page.click('[data-testid=wheel-lift-h-val]'); await page.fill('[data-testid=wheel-lift-h-num]', '90'); await page.keyboard.press('Enter');
    pd = await saved();
    const lw = pd.clips.find((c) => c.id === c0.id).grade?.lift;
    lw && Math.hypot(lw.x, lw.y) > 0.45 && Math.hypot(lw.x, lw.y) < 0.55 ? ok(`Farbrad per Zahl: Stärke 50 %, Farbton 90° → (${lw.x.toFixed(2)}, ${lw.y.toFixed(2)})`) : fail('Rad-Zahlen ' + JSON.stringify(lw));
    await page.locator('[data-testid=wheel-lift-reset]').click();
    await page.click('[data-testid=wheels-fine]');
    const base = await rgbNow();
    const pad = page.locator('[data-testid=wheel-gain-pad]');
    await pad.scrollIntoViewIfNeeded();
    const pb = await pad.boundingBox();
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await page.mouse.down();
    await page.mouse.move(pb.x + pb.width * 0.98, pb.y + pb.height / 2, { steps: 8 }); await page.mouse.up();
    pd = await saved();
    const red = await rgbNow();
    const gx = pd.clips.find((c) => c.id === c0.id).grade?.gain?.x ?? 0;
    gx > 0.8 && red[0] - red[2] > base[0] - base[2] + 8 ? ok(`Farbrad „Lichter“ Richtung Rot: Vorschau röter (R−B ${Math.round(base[0] - base[2])} → ${Math.round(red[0] - red[2])})`) : fail(`Farbrad: x ${gx}, R−B ${base[0] - base[2]} → ${red[0] - red[2]}`);
    await page.locator('[data-testid=wheel-gain-reset]').click();
    // Echte Finger-Geste (iPad): Punkt in der Mitte anfassen und nach rechts (Rot) ziehen → relativ, ohne Sprung
    {
      const gp = page.locator('[data-testid=wheel-gamma-pad]');
      await gp.scrollIntoViewIfNeeded();
      const b = await gp.boundingBox();
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const base2 = await rgbNow();
      await touch('touchStart', [{ x: cx, y: cy }]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: cx + (b.width * 0.4 * i) / 8, y: cy }]);
      await touch('touchEnd', []);
      pd = await saved();
      const gm = pd.clips.find((c) => c.id === c0.id).grade?.gamma;
      const red2 = await rgbNow();
      gm && gm.x > 0.65 && Math.abs(gm.y) < 0.1 && red2[0] - red2[2] > base2[0] - base2[2] + 5 ? ok(`Farbrad per Finger (Mitten → Rot, x ${gm.x.toFixed(2)}): Vorschau röter (R−B ${Math.round(base2[0] - base2[2])} → ${Math.round(red2[0] - red2[2])})`) : fail('Farbrad Touch ' + JSON.stringify({ gm, base2, red2 }));
      // Doppeltippen setzt zurück
      await touch('touchStart', [{ x: cx, y: cy - 20 }]); await touch('touchEnd', []);
      await page.waitForTimeout(80);
      await touch('touchStart', [{ x: cx, y: cy - 20 }]); await touch('touchEnd', []);
      pd = await saved();
      const gm2 = pd.clips.find((c) => c.id === c0.id).grade?.gamma;
      !gm2 || (gm2.x === 0 && gm2.y === 0) ? ok('Doppeltippen setzt das Farbrad zurück') : fail('Doppeltipp ' + JSON.stringify(gm2));
    }

    await page.click('[data-testid=ctab-kurven]');
    await page.click('[data-testid=curve-preset-s]');
    const sv = page.locator('[data-testid=curve-svg]'); await sv.scrollIntoViewIfNeeded();
    const svb = await sv.boundingBox();
    await page.mouse.click(svb.x + svb.width * 0.62, svb.y + svb.height * 0.2);
    await page.click('[data-testid=curve-ch-b]'); await page.click('[data-testid=curve-preset-hell]');
    pd = await saved();
    const cv = pd.clips.find((c) => c.id === c0.id).grade?.curves;
    cv?.m?.length === 5 && cv.b?.length === 3 && (await page.locator('[data-testid=curve-pt]').count()) === 3 ? ok('Kurven: S-Kurve + eigener Punkt (5 Punkte), Blau-Kurve aufgehellt') : fail('Kurven ' + JSON.stringify(cv));

    await page.click('[data-testid=ctab-hsl]');
    await page.click('[data-testid=hsl-band-blau]');
    await page.locator('[data-testid=hsl-sat]').fill('0.8');
    await page.click('[data-testid=hsl-band-orange]');
    await page.locator('[data-testid=hsl-lum]').fill('0.4');
    pd = await saved();
    const hsl = pd.clips.find((c) => c.id === c0.id).grade?.hsl;
    hsl?.[5]?.[1] === 0.8 && hsl?.[1]?.[2] === 0.4 ? ok('Einzelne Farben: Blau kräftiger, Orange heller') : fail('HSL ' + JSON.stringify(hsl));

    await page.click('[data-testid=ctab-auswahl]');
    await page.click('[data-testid=qual-pick]');
    await page.waitForSelector('[data-testid=pick-hint]');
    const pv = await page.locator('[data-testid=preview-canvas]').boundingBox();
    await page.mouse.click(pv.x + pv.width * 0.5, pv.y + pv.height * 0.5);
    await page.waitForSelector('[data-testid=pick-hint]', { state: 'detached', timeout: 3000 }).catch(() => {});
    pd = await saved();
    const q = pd.clips.find((c) => c.id === c0.id).grade?.qual;
    q?.on && typeof q.hue === 'number' && q.lum[1] > q.lum[0] ? ok(`Pipette: Farbe gemessen (Farbton ${q.hue}°, Helligkeit ${q.lum[0]}–${q.lum[1]})`) : fail('Pipette ' + JSON.stringify(q));
    await page.click('[data-testid=qual-show]');
    const mk = await rgbNow();
    Math.abs(mk[0] - mk[1]) < 3 && Math.abs(mk[1] - mk[2]) < 3 && mk[0] > 5 ? ok(`„Auswahl zeigen“: Vorschau zeigt Schwarz-Weiß-Maske (${Math.round(mk[0])})`) : fail('Maske ' + mk.map(Math.round));
    await page.click('[data-testid=qual-show]');
    await page.locator('[data-testid=qual-dsat]').fill('-1');
    pd = await saved();
    pd.clips.find((c) => c.id === c0.id).grade?.qual?.dSat === -1 ? ok('In der Auswahl entsättigt') : fail('Auswahl-Korrektur');

    if (!(await page.locator('[data-testid=scopes]').isVisible())) await page.click('[data-testid=color-scopes-toggle]');
    const lit = {};
    for (const k of ['wave', 'parade', 'vector', 'hist']) { await page.click(`[data-testid=scope-${k}]`); await sleep(700); lit[k] = await canvasLit('[data-testid=scope-canvas]'); }
    const hint = await page.locator('[data-testid=scope-hint]').innerText();
    Object.values(lit).every((n) => n > 20) && !/Warte/.test(hint) ? ok(`Messanzeigen zeichnen (${Object.entries(lit).map(([k, n]) => `${k} ${n}`).join(', ')}) · „${hint}“`) : fail('Messanzeigen ' + JSON.stringify(lit) + ' ' + hint);
    await page.click('[data-testid=scope-wave]');

    const after = await rgbNow();
    await page.click('[data-testid=color-compare]');
    await page.waitForSelector('[data-testid=compare-handle]');
    const hb = await page.locator('[data-testid=compare-handle]').boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
    await page.mouse.move(pv.x + pv.width * 0.98, hb.y + hb.height / 2, { steps: 6 }); await page.mouse.up();
    const before = await rgbNow();
    const diff = Math.abs(before[0] - after[0]) + Math.abs(before[1] - after[1]) + Math.abs(before[2] - after[2]);
    await page.screenshot({ path: out + `${DEVICE}-color.png` });
    diff > 6 ? ok(`Vorher/Nachher: Trennlinie ganz rechts zeigt das Original (Unterschied ${Math.round(diff)})`) : fail('Vorher/Nachher ohne Unterschied ' + diff);
    await page.click('[data-testid=ref-frame]');
    await page.waitForSelector('[data-testid=compare-ref]', { timeout: 15000 }).then(() => ok('Referenzbild: aktuelles Bild gemerkt, links der Trennlinie sichtbar'), () => fail('Referenzbild fehlt'));
    await page.click('[data-testid=ref-clear]');
    (await page.locator('[data-testid=compare-ref]').count()) === 0 ? ok('Zurück zum Vergleich mit dem Original') : fail('Referenz nicht entfernt');
    await page.click('[data-testid=color-compare]');

    await page.click('[data-testid=color-copy]');
    await closePanel();
    await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${c1.id}"]`));
    await tool('clip-color');
    await page.click('[data-testid=color-paste]');
    pd = await saved();
    const g0 = pd.clips.find((c) => c.id === c0.id).grade, g1 = pd.clips.find((c) => c.id === c1.id).grade;
    JSON.stringify(g0) === JSON.stringify(g1) ? ok('Farbe auf zweiten Clip übertragen') : fail('Farbe einfügen');
    await page.click('[data-testid=color-reset]');
    pd = await saved();
    !pd.clips.find((c) => c.id === c1.id).grade ? ok('Farbe des zweiten Clips zurückgesetzt') : fail('Zurücksetzen');
    await page.keyboard.press('Control+z');
    pd = await saved();
    pd.clips.find((c) => c.id === c1.id).grade ? ok('Rückgängig stellt die Farbe wieder her') : fail('Undo Farbe');
    await page.click('[data-testid=color-reset]');
    await closePanel();
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    pageErrors.length === colErr0 ? ok('Farbseite ohne Fehler') : fail('Fehler auf der Farbseite: ' + pageErrors.slice(colErr0).join(' | '));
  }

  step('Farbwähler: Farbring, Feld, Deckkraft, HEX, alt/neu, Pipette, zuletzt benutzt');
  {
    const cpErr0 = pageErrors.length;
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    const tc = page.locator('[data-testid=clip-text]').first();
    const tStart = await tc.evaluate((el) => el.dataset.clip);
    pd = await saved();
    const tClip = pd.clips.find((c) => c.id === tStart) ?? pd.clips.find((c) => c.text);
    const textColor = async () => { const d = await saved(); return d.clips.find((c) => c.id === tClip.id)?.text; };
    await page.keyboard.press('Home'); for (let i = 0; i < Math.round((tClip.start + 0.6) * 30); i++) await page.keyboard.press('ArrowRight');
    await selectClip(tc);
    await tool('clip-textstyle');
    const before = (await textColor()).color;
    await page.click('[data-testid=color-text]');
    await page.waitForSelector('[data-testid=cp-panel]');
    const histBefore = await page.evaluate(() => 0);
    // Ring: Farbton Blau (unten links ≈ 240° → im Bildschirm-Winkel 240° = unten links? hier: rechts=0°, unten=90°, links=180°, oben=270°)
    const area = await page.locator('[data-testid=cp-area]').boundingBox();
    const cx = area.x + area.width / 2, cy = area.y + area.height / 2, R = area.width / 2 - 12;
    const at = (deg) => ({ x: cx + Math.cos((deg * Math.PI) / 180) * R, y: cy + Math.sin((deg * Math.PI) / 180) * R });
    await page.mouse.move(at(0).x, at(0).y); await page.mouse.down();
    await page.mouse.move(at(120).x, at(120).y, { steps: 6 });
    await page.mouse.move(at(240).x, at(240).y, { steps: 6 });
    const liveMid = (await textColor()).color; // schon während des Ziehens gespeichert (live)
    await page.mouse.up();
    // Feld: oben rechts = volle Sättigung, volle Helligkeit
    const sv = await page.locator('[data-testid=cp-sv]').boundingBox();
    await page.mouse.click(sv.x + sv.width - 2, sv.y + 2);
    let c1 = (await textColor()).color;
    const hue = await page.evaluate((h) => { const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return Math.round((x * 60 + 360) % 360); }, c1);
    liveMid !== before && Math.abs(hue - 240) < 8 && /^#[0-9a-f]{6}$/.test(c1) ? ok(`Farbring + Feld: Farbe live geändert (${before} → ${c1}, Farbton ${hue}°)`) : fail(`Farbring: ${before} → live ${liveMid} → ${c1} (Farbton ${hue})`);
    // HEX eintippen
    await page.fill('[data-testid=cp-hex]', '#FF8000');
    c1 = (await textColor()).color;
    const rIn = await page.locator('[data-testid=cp-r]').inputValue();
    c1 === '#ff8000' && rIn === '255' ? ok('HEX eingetippt → #ff8000, RGB-Felder folgen (R 255)') : fail(`HEX: ${c1}, R ${rIn}`);
    await page.fill('[data-testid=cp-g]', '64');
    c1 = (await textColor()).color;
    c1 === '#ff4000' ? ok('RGB eingetippt (G 64) → #ff4000') : fail('RGB: ' + c1);
    // Deckkraft auf ~50 %
    const al = await page.locator('[data-testid=cp-alpha]').boundingBox();
    await page.mouse.click(al.x + al.width / 2, al.y + al.height / 2);
    c1 = (await textColor()).color;
    const a = parseInt(c1.slice(7, 9), 16) / 255;
    c1.length === 9 && Math.abs(a - 0.5) < 0.06 ? ok(`Deckkraft 50 % → ${c1}`) : fail('Deckkraft ' + c1);
    // Alt/Neu: „Alt“ stellt die Ausgangsfarbe wieder her
    await page.click('[data-testid=cp-old]');
    c1 = (await textColor()).color;
    c1 === before ? ok('„Alt“ stellt die vorherige Farbe wieder her') : fail(`Alt: ${c1} statt ${before}`);
    // HSL-Felder, Kopieren/Einfügen, Paletten
    await page.fill('[data-testid=cp-h]', '240'); await page.fill('[data-testid=cp-s]', '100'); await page.fill('[data-testid=cp-l]', '50');
    c1 = (await textColor()).color;
    c1 === '#0000ff' ? ok('HSL-Eingabe 240°/100 %/50 % → #0000ff') : fail('HSL ' + c1);
    await page.click('[data-testid=cp-copy]');
    await page.click('[data-testid=cp-pal-add]');
    await page.fill('[data-testid=cp-hex]', '#FFFF00');
    await page.click('[data-testid=cp-paste]');
    await sleep(200);
    c1 = (await textColor()).color;
    c1 === '#0000ff' ? ok('Farbe kopiert und wieder eingefügt') : fail('Kopieren/Einfügen ' + c1);
    await page.fill('[data-testid=cp-hex]', '#FFFF00');
    const palN = await page.locator('[data-testid=cp-pal-color]').count();
    await page.locator('[data-testid=cp-pal-color]').last().click();
    c1 = (await textColor()).color;
    palN >= 1 && c1 === '#0000ff' ? ok(`Palette: Farbe gespeichert (${palN}) und per Tipp übernommen`) : fail(`Palette ${palN} ${c1}`);
    await page.fill('[data-testid=cp-hex]', '#22AA55');
    // Pipette: ins Vorschaubild tippen
    await page.click('[data-testid=cp-eyedrop]');
    await page.waitForSelector('[data-testid=cp-picking]');
    const pv = await page.locator('[data-testid=preview-canvas]').boundingBox();
    await page.mouse.click(pv.x + pv.width * 0.3, pv.y + pv.height * 0.3);
    await page.waitForSelector('[data-testid=cp-panel]', { timeout: 5000 }).catch(() => {});
    const picked = (await textColor()).color;
    picked !== '#22aa55' && /^#[0-9a-f]{6}$/.test(picked) ? ok(`Pipette nimmt Farbe aus der Vorschau: ${picked}`) : fail('Pipette ' + picked);
    await page.click('[data-testid=cp-done]');
    // Zuletzt benutzt + Rückgängig
    await page.click('[data-testid=color-text]');
    const recentN = await page.locator('[data-testid=cp-recent-color]').count();
    recentN >= 2 ? ok(`Zuletzt benutzte Farben: ${recentN}`) : fail('Zuletzt benutzt ' + recentN);
    await page.locator('[data-testid=cp-recent-color]').nth(1).click();
    const fromRecent = (await textColor()).color;
    await page.click('[data-testid=cp-done]');
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('Control+z');
    const undone = (await textColor()).color;
    fromRecent !== picked && undone === picked ? ok(`Farbe aus „Zuletzt“ übernommen (${fromRecent}), Rückgängig → ${undone}`) : fail(`Zuletzt/Undo: ${fromRecent} → ${undone} (vorher ${picked})`);
    await page.click('[data-testid=color-text]');
    await page.screenshot({ path: out + `${DEVICE}-colorpicker.png` });
    await page.click('[data-testid=cp-done]');
    await closePanel();
    pageErrors.length === cpErr0 ? ok('Farbwähler ohne Fehler') : fail('Fehler im Farbwähler: ' + pageErrors.slice(cpErr0).join(' | '));
  }

  step('Etappe F: Drag & Drop, Effekt-Ebene, Animationen, Presets, Vorlagen');
  {
    const fErr0 = pageErrors.length;
    const back = () => page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await back();
    const tl = page.locator('[data-testid=timeline]');
    const zoomNow = async () => +(await tl.getAttribute('data-zoom'));
    // 1) Bild aus der Mediathek mit der Maus auf die Overlay-Spur ziehen
    pd = await saved();
    const ovN = pd.clips.filter((c) => c.track === 'overlay').length;
    const tNow = +(await tl.getAttribute('data-time'));
    await openPanel('library'); await page.click('[data-testid=tab-image]');
    const th = page.locator('[data-testid=thumb] [data-testid=add-asset]').first();
    const tb = await th.boundingBox();
    // Zielspur in den sichtbaren Bereich der Timeline holen (wie der Nutzer, der dorthin scrollt)
    const showRow = (sel) => page.locator(sel).evaluate((el) => { const tlEl = document.querySelector('[data-testid=timeline]'); const t = tlEl.getBoundingClientRect(), r = el.getBoundingClientRect(); tlEl.scrollTop += r.top - t.top - Math.max(30, (t.height - r.height) / 2); });
    await showRow('[data-row="overlay:0"]');
    const row = await page.locator('[data-row="overlay:0"]').boundingBox();
    const tlb = await tl.boundingBox();
    const dropX = tlb.x + tlb.width / 2 + 60, dropY = row.y + row.height / 2;
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2 + 20, tb.y + tb.height / 2 - 20, { steps: 3 });
    await page.waitForSelector('[data-testid=drag-layer]', { timeout: 3000 }).catch(() => {});
    await page.mouse.move(dropX, dropY, { steps: 12 });
    const hint = await page.locator('[data-testid=drag-hint]').innerText().catch(() => '');
    await page.mouse.up();
    pd = await saved();
    const z = await zoomNow();
    const ov = pd.clips.filter((c) => c.track === 'overlay');
    const newest = ov.sort((a, b) => Math.abs(a.start - (tNow + 60 / z)) - Math.abs(b.start - (tNow + 60 / z)))[0];
    ov.length === ovN + 1 && Math.abs(newest.start - (tNow + 60 / z)) < 0.35 ? ok(`Drag & Drop: Bild auf Overlay-Spur bei ${newest.start.toFixed(2)} s abgelegt („${hint}“)`) : fail(`Drag & Drop Maus: ${ovN} → ${ov.length}, Start ${newest?.start} statt ≈${(tNow + 60 / z).toFixed(2)} („${hint}“)`);
    // 2) Ton mit dem Finger (lange halten, dann ziehen) auf die Musik-Spur
    if (DEVICE === 'phone') {
      await closePanel(); await back();
      await openPanel('audio'); await page.click('[data-testid=tab-sfx]');
      const ar = page.locator('[data-testid=audio-row]').first();
      const ab = await ar.boundingBox();
      pd = await saved();
      const muN = pd.clips.filter((c) => c.track === 'music').length;
      await showRow('[data-row="music:0"]');
      const mrow = await page.locator('[data-row="music:0"]').boundingBox();
      const p0 = { x: ab.x + ab.width * 0.45, y: ab.y + ab.height / 2 };
      await touch('touchStart', [p0]); await sleep(450);
      await dragTouch(p0, { x: tlb.x + tlb.width / 2 + 30, y: mrow.y + mrow.height / 2 }, 14);
      await touch('touchEnd', []);
      pd = await saved();
      const muN2 = pd.clips.filter((c) => c.track === 'music').length;
      muN2 === muN + 1 ? ok('Drag & Drop mit dem Finger: Sound auf die Musik-Spur gelegt') : fail(`Finger-Drag: Musik ${muN} → ${muN2}`);
    }
    await closePanel(); await back();
    // 3) Datei von außen (Finder/„Dateien“) direkt in die Timeline fallen lassen
    const nBefore = (await saved()).clips.length;
    const photo = (await import('node:fs')).readFileSync(fx('photo.jpg')).toString('base64');
    await page.evaluate(async ({ b64, x, y }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer(); dt.items.add(new File([bin], 'urlaub.jpg', { type: 'image/jpeg' }));
      const el = document.querySelector('[data-testid=timeline-wrap]');
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, { b64: photo, x: dropX, y: (await page.locator('[data-row="video:0"]').boundingBox()).y + 20 });
    await page.waitForFunction(() => /Eingefügt/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    pd = await saved();
    pd.clips.length === nBefore + 1 && pd.clips.some((c) => c.track === 'video' && c.id === pd.clips[pd.clips.length - 1].id) ? ok('Datei von außen in die Timeline gezogen → importiert und eingefügt') : fail(`Datei-Drop: ${nBefore} → ${pd.clips.length}`);
    await back();
    // 4) Effekt-Ebene über alles: Schwarz-Weiß
    await openPanel('effects');
    await page.click('[data-testid=add-adjust]');
    await page.click('[data-testid=filter-noir]');
    await closePanel();
    pd = await saved();
    const adj = pd.clips.find((c) => c.track === 'adjust');
    await page.keyboard.press('Home'); for (let i = 0; i < Math.round((adj.start + 0.4) * 30); i++) await page.keyboard.press('ArrowRight');
    await sleep(600);
    const shot = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
    const sat = await page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 36; t.height = 64; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 36, 64); const d = g.getImageData(0, 0, 36, 64).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); return s / (d.length / 4); }, shot);
    adj && adj.filter === 'noir' && sat < 8 ? ok(`Effekt-Ebene (Noir) färbt alles darunter schwarz-weiß (Buntheit ${sat.toFixed(1)})`) : fail(`Effekt-Ebene: ${JSON.stringify(adj && { f: adj.filter })} Buntheit ${sat}`);
    // F4: Farbkorrektur (Look/Räder) auf der Effekt-Ebene wirkt auf alles darunter
    {
      const adjLoc = page.locator(`[data-testid^="clip-"][data-clip="${adj.id}"]`);
      await selectClip(adjLoc);
      await tool('clip-color');
      await page.waitForSelector('[data-testid=color-panel]');
      await page.click('[data-testid=ctab-looks]');
      await page.click('[data-testid=look-sunset]');
      await closePanel();
      await sleep(600);
      const shot2 = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64');
      const rgb = await page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 36; t.height = 64; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 36, 64); const d = g.getImageData(0, 0, 36, 64).data; const s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map((v) => v / (d.length / 4)); }, shot2);
      pd = await saved();
      const adj2 = pd.clips.find((c) => c.id === adj.id);
      adj2.grade && rgb[0] > rgb[2] + 3 ? ok(`Grading auf der Effekt-Ebene: Look „Sonnenuntergang“ färbt das Schwarz-Weiß-Bild warm (R ${rgb[0].toFixed(0)} > B ${rgb[2].toFixed(0)})`) : fail('Grading Effekt-Ebene ' + JSON.stringify({ g: adj2.grade, rgb }));
    }
    await back();
    // 5) Animation: eingebaute „Aufploppen“, eigene speichern und auf einen Text legen
    const ovClip = page.locator(`[data-testid^="clip-"][data-clip="${newest.id}"]`);
    await selectClip(ovClip);
    await tool('clip-presets');
    await page.click('[data-testid=anim-pop]');
    pd = await saved();
    let oc = pd.clips.find((c) => c.id === newest.id);
    const baseScale = oc.transform?.scale ?? 1;
    oc.keyframes?.length === 2 && Math.abs(oc.keyframes[0].scale - baseScale * 0.3) < 0.01 && oc.keyframes[1].ease === 'bounce' ? ok('Animation „Aufploppen“ angewendet (relativ zur Stickergröße)') : fail('Aufploppen ' + JSON.stringify(oc.keyframes));
    await page.click('[data-testid=anim-save-open]');
    await page.fill('[data-testid=anim-name]', 'Mein Plopp');
    await page.click('[data-testid=anim-save]');
    await page.waitForSelector('[data-testid=anim-mine]');
    await closePanel(); await back();
    // F4: eigene Bézier-Kurve, Bewegungsunschärfe aus der Keyframe-Bewegung, Keyframes kopieren/einfügen
    {
      const f4Err = pageErrors.length;
      pd = await saved();
      let oc2 = pd.clips.find((c) => c.id === newest.id);
      const k0 = oc2.keyframes[0].t, k1 = oc2.keyframes[1].t;
      await selectClip(ovClip);
      await tool('clip-transform');
      await page.locator('[aria-label^="Keyframe "]').nth(1).click();
      await page.click('[data-testid=kf-ease-custom]');
      await page.waitForSelector('[data-testid=kf-bez]');
      const hb = await page.locator('[data-testid=kf-bez-h1]').boundingBox();
      const sb = await page.locator('[data-testid=kf-bez] svg').boundingBox();
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
      await page.mouse.move(sb.x + sb.width * 0.15, sb.y + sb.height * 0.15, { steps: 6 }); await page.mouse.up();
      pd = await saved(); oc2 = pd.clips.find((c) => c.id === newest.id);
      const kb = oc2.keyframes.find((k) => Math.abs(k.t - k1) < 0.02);
      kb?.ease === 'custom' && kb.bez?.[1] > 1 ? ok(`Eigene Bézier-Kurve gezogen: ${kb.bez.join(', ')} (überschwingt)`) : fail('Bézier ' + JSON.stringify(kb));
      await closePanel();
      // Unschärfe: gleiches Bild mit und ohne Unschärfe vergleichen (mitten in der Bewegung)
      const goto = async (tt) => { await page.keyboard.press('Home'); for (let i = 0; i < Math.round(tt * 30); i++) await page.keyboard.press('ArrowRight'); await sleep(600); };
      const px = async () => { const b64 = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64'); return page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 90; t.height = 160; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 90, 160); return Array.from(g.getImageData(0, 0, 90, 160).data); }, b64); };
      await goto(oc2.start + (k0 + k1) / 2);
      const pA = await px();
      await tool('clip-transform');
      await page.locator('[data-testid=kf-blur]').fill('0.8');
      await closePanel();
      await sleep(400);
      const pB = await px();
      let diff = 0; for (let i = 0; i < pA.length; i++) diff += Math.abs(pA[i] - pB[i]); diff /= pA.length;
      pd = await saved(); oc2 = pd.clips.find((c) => c.id === newest.id);
      oc2.motionBlur === 0.8 && diff > 0.3 ? ok(`Bewegungsunschärfe 80 %: Vorschau mitten in der Bewegung verwischt (Δ ${diff.toFixed(2)})`) : fail('Unschärfe ' + JSON.stringify({ mb: oc2.motionBlur, diff }));
      // Kopieren und am zweiten Keyframe wieder einfügen → Bewegung wiederholt sich
      await tool('clip-transform');
      await page.click('[data-testid=kf-copy]');
      await page.locator('[aria-label^="Keyframe "]').nth(1).click();
      await page.click('[data-testid=kf-paste]');
      pd = await saved(); oc2 = pd.clips.find((c) => c.id === newest.id);
      const ts = oc2.keyframes.map((k) => +k.t.toFixed(3));
      ts.length === 3 && Math.abs(ts[2] - (k1 + (k1 - k0))) < 0.02 ? ok(`Keyframes kopiert und am Abspielkopf eingefügt: ${ts.join(' / ')} s`) : fail('Einfügen ' + JSON.stringify(ts));
      await closePanel(); await back();
      pageErrors.length === f4Err ? ok('Keyframe-Werkzeuge ohne Fehler') : fail('Fehler: ' + pageErrors.slice(f4Err).join(' | '));
    }
    await tl.evaluate((el) => { el.scrollTop = 0; });
    await selectClip(page.locator('[data-testid=clip-text]').first());
    const textId = await page.locator('[data-testid=clip-text]').first().getAttribute('data-clip');
    await tool('clip-presets');
    (await page.locator('[data-testid=anim-preview]').count()) > 5 ? ok('Animationen mit bewegter Vorschau') : fail('keine Animations-Vorschau');
    await page.click('[data-testid=anim-group-loop]');
    await page.waitForSelector('[data-testid=anim-heartbeat]');
    await page.click('[data-testid=anim-group-mine]');
    await page.locator('[data-testid=anim-mine]').first().click();
    pd = await saved();
    const tk = pd.clips.find((c) => c.id === textId);
    tk.keyframes?.length === 2 && Math.abs(tk.keyframes[1].x - tk.text.x) < 1e-6 ? ok('Eigene Animation „Mein Plopp“ gespeichert und auf einen Text gelegt') : fail('Eigene Animation ' + JSON.stringify(tk.keyframes));
    // Baukasten: „Raus“-Animation nach links mit Feder, ausprobieren und speichern
    await page.click('[data-testid=anim-build-open]');
    await page.waitForSelector('[data-testid=anim-builder]');
    await page.click('[data-testid=ab-kind-out]');
    await page.click('[data-testid=ab-dir-l]');
    await page.click('[data-testid=ab-ease-spring]');
    await page.click('[data-testid=ab-try]');
    pd = await saved();
    const tbc = pd.clips.find((c) => c.id === textId);
    const lastK = tbc.keyframes?.[tbc.keyframes.length - 1];
    lastK && lastK.opacity === 0 && lastK.x < tbc.text.x - 0.5 && lastK.ease === 'spring' && Math.abs(lastK.t - tbc.duration) < 1e-3 ? ok('Baukasten: Raus-Animation (nach links, Feder) am Text ausprobiert') : fail('Baukasten ' + JSON.stringify(tbc.keyframes));
    await page.fill('[data-testid=ab-name]', 'Mein Abgang');
    await page.click('[data-testid=ab-save]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=anim-mine]')].some((e) => e.textContent.includes('Mein Abgang')));
    ok('Eigene Animation aus dem Baukasten gespeichert');
    await closePanel(); await back();
    // T1: Text- und Motion-Studio – Bauchbinde aus der Vorlage, Feinschliff, Animationsparameter, Vorlage ex-/importieren
    {
      const t1Err = pageErrors.length;
      pd = await saved();
      const before = new Set(pd.clips.map((c) => c.id));
      await openPanel('text');
      await page.waitForSelector('[data-testid=text-grafik]');
      (await page.locator('[data-testid=add-text-grafik]').count()) >= 6 ? ok('Bauchbinden, Callouts & Pfeile als Vorlagen') : fail('Grafik-Vorlagen fehlen');
      await page.locator('[data-testid=add-text-grafik]').first().click();
      await closePanel();
      pd = await saved();
      let tc = pd.clips.find((c) => !before.has(c.id) && c.text);
      tc?.text.deco === 'bar' && tc.text.content.includes('\n') ? ok('Bauchbinde (zweizeilig, Balken) eingefügt') : fail('Bauchbinde ' + JSON.stringify(tc?.text));
      const tSel = page.locator(`[data-clip="${tc.id}"]`);
      const goto = async (tt) => { await page.keyboard.press('Home'); for (let i = 0; i < Math.round(tt * 30); i++) await page.keyboard.press('ArrowRight'); await sleep(500); };
      const px = async () => { const b64 = (await page.locator('[data-testid=preview-canvas]').screenshot()).toString('base64'); return page.evaluate(async (b) => { const img = new Image(); img.src = 'data:image/png;base64,' + b; await img.decode(); const t = document.createElement('canvas'); t.width = 90; t.height = 160; const g = t.getContext('2d'); g.drawImage(img, 0, 0, 90, 160); return Array.from(g.getImageData(0, 0, 90, 160).data); }, b64); };
      const dif = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
      await page.evaluate(() => document.activeElement?.blur?.());
      await goto(tc.start + tc.duration / 2);
      const p0 = await px();
      // Neuer Text ist schon ausgewählt (nochmal antippen = Doppeltipp → Schnell-Eingabe)
      if (!(await page.locator('[data-testid=tool-clip-text]').isVisible()) && !(await page.locator('[data-testid=tool-all]').isVisible())) await selectClip(tSel);
      if (await page.locator('[data-testid=text-quick]').isVisible()) await page.click('[data-testid=text-quick-done]');
      await tool('clip-textstyle');
      await page.waitForSelector('[data-testid=text-fine]');
      await page.locator('[data-testid=text-ls]').fill('30');
      await page.locator('[data-testid=text-lh]').fill('1.8');
      await page.click('[data-testid=text-grad]');
      await page.locator('[data-testid=text-glow]').fill('60');
      await page.click('[data-testid=text-deco-callout]');
      pd = await saved(); tc = pd.clips.find((c) => c.id === tc.id);
      const tx = tc.text;
      tx.letterSpacing === 30 && tx.lineHeight === 1.8 && tx.gradient?.on && tx.glow?.size === 60 && tx.deco === 'callout' ? ok('Feinschliff: Laufweite 30, Zeilenabstand 1,8, Verlauf, Leuchten, Sprechblase') : fail('Feinschliff ' + JSON.stringify(tx));
      await page.click('[data-testid=text-deco-arrow]');
      await page.click('[data-testid=text-arrow-up]');
      await closePanel();
      await page.evaluate(() => document.activeElement?.blur?.());
      await sleep(400);
      const p1 = await px();
      const dT = dif(p0, p1);
      pd = await saved(); tc = pd.clips.find((c) => c.id === tc.id);
      tc.text.deco === 'arrow' && tc.text.arrowDir === 'up' && dT > 0.3 ? ok(`Pfeil nach oben, Vorschau zeigt die Änderungen (Δ ${dT.toFixed(2)})`) : fail('Pfeil/Vorschau ' + JSON.stringify({ d: tc.text.deco, a: tc.text.arrowDir, dT }));
      // Animationsparameter
      await tool('clip-anim');
      await page.locator('[data-testid=anim-strength]').fill('2');
      await page.locator('[data-testid=anim-out-dur]').fill('1.2');
      await closePanel();
      pd = await saved(); tc = pd.clips.find((c) => c.id === tc.id);
      tc.text.animStrength === 2 && tc.text.animOutDuration === 1.2 ? ok('Animation: Stärke 200 %, Ausblenden 1,2 s') : fail('Anim-Parameter ' + JSON.stringify({ s: tc.text.animStrength, o: tc.text.animOutDuration }));
      // Wirkung: Einblenden mit doppelter Stärke sieht anders aus
      await goto(tc.start + 0.15);
      const pS2 = await px();
      await tool('clip-anim'); await page.locator('[data-testid=anim-strength]').fill('0.2'); await closePanel();
      await page.evaluate(() => document.activeElement?.blur?.()); await sleep(400);
      const pS0 = await px();
      const dS = dif(pS2, pS0);
      dS > 0.2 ? ok(`Animationsstärke wirkt in der Vorschau (Δ ${dS.toFixed(2)})`) : fail('Stärke ohne Wirkung ' + dS);
      // Als Vorlage speichern, als Datei exportieren, wieder importieren
      await tool('clip-textstyle');
      await page.fill('[data-testid=text-tpl-name]', 'T1 Pfeil');
      await page.click('[data-testid=text-tpl-save]');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('[data-testid=text-tpl-export]')]);
      const tf = JSON.parse(readFileSync(await dl.path(), 'utf8'));
      tf.kind === 'easycut-text' && tf.name === 'T1 Pfeil' && dl.suggestedFilename().startsWith('T1 Pfeil') && tf.style.deco === 'arrow' && tf.style.letterSpacing === 30 && !tf.style.words ? ok(`Text-Vorlage als Datei exportiert (${dl.suggestedFilename()})`) : fail('Text-Export ' + JSON.stringify(tf).slice(0, 200));
      await closePanel(); if (await page.locator('[data-testid=tool-back]').isVisible()) await page.locator('[data-testid=tool-back]').click();
      await openPanel('text');
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=text-mine]')].some((e) => e.textContent.includes('T1 Pfeil')));
      tf.name = 'Importiert Blau'; tf.style.color = '#3b82f6'; tf.style.evil = '<script>';
      await page.setInputFiles('[data-testid=text-import-input]', { name: 'x.easycut-text.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tf)) });
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=text-mine]')].some((e) => e.textContent.includes('Importiert Blau')));
      pd = await saved(); const before2 = new Set(pd.clips.map((c) => c.id));
      await page.locator('[data-testid=text-mine]', { hasText: 'Importiert Blau' }).click();
      await closePanel();
      pd = await saved();
      const ic = pd.clips.find((c) => !before2.has(c.id) && c.text);
      ic?.text.color === '#3b82f6' && ic.text.deco === 'arrow' && ic.text.gradient?.on && !('evil' in ic.text) ? ok('Text-Vorlage importiert und eingefügt (unbekannte Felder verworfen)') : fail('Import ' + JSON.stringify(ic?.text));
      // Importiert-Vorlage löschen
      await openPanel('text');
      await page.waitForSelector('[data-testid=text-mine]'); // Liste lädt kurz nach dem Öffnen
      const nm = await page.locator('[data-testid=text-mine]').count();
      await page.locator('[data-testid=text-mine-del]').last().click();
      const gone = await page.waitForFunction((n) => document.querySelectorAll('[data-testid=text-mine]').length === n - 1, nm, { timeout: 5000 }).then(() => true, () => false);
      gone ? ok('Eigene Text-Vorlage gelöscht') : fail('Löschen: ' + nm + ' → ' + (await page.locator('[data-testid=text-mine]').count()));
      await closePanel(); if (await page.locator('[data-testid=tool-back]').isVisible()) await page.locator('[data-testid=tool-back]').click();
      pageErrors.length === t1Err ? ok('Text-Studio ohne Fehler') : fail('Fehler: ' + pageErrors.slice(t1Err).join(' | '));
    }
    // 6) Preset: Look eines Videos speichern und auf ein anderes übertragen
    const vids = pd.clips.filter((c) => c.track === 'video' && c.filter && c.filter !== 'none').sort((a, b) => a.start - b.start);
    const srcV = vids[0];
    const dstV = pd.clips.filter((c) => c.track === 'video' && c.id !== srcV.id && c.filter !== srcV.filter)[0];
    await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${srcV.id}"]`));
    await tool('clip-presets');
    await page.click('[data-testid=preset-save-open]');
    const colorOn = /opt-on/.test(await page.locator('[data-testid=pg-color]').getAttribute('class'));
    await page.fill('[data-testid=preset-name]', 'Mein Look');
    await page.click('[data-testid=preset-save]');
    await page.waitForSelector('[data-testid=preset-mine]');
    await closePanel(); await back();
    await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${dstV.id}"]`));
    await tool('clip-presets');
    await page.locator('[data-testid=preset-mine]').first().click();
    pd = await saved();
    const got = pd.clips.find((c) => c.id === dstV.id);
    colorOn && got.filter === srcV.filter && got.lut === srcV.lut ? ok(`Preset „Mein Look“ (${srcV.filter}${srcV.lut ? ' + ' + srcV.lut : ''}) auf anderes Video übertragen`) : fail(`Preset: ${got.filter}/${got.lut} statt ${srcV.filter}/${srcV.lut} (Farbe vorgewählt ${colorOn})`);
    await closePanel(); await back();
    // 6b) Aktive Effekte: fx-Abzeichen, einzeln ausschalten (Einstellung bleibt), wieder an, Abwählen durch Tippen daneben
    await selectClip(page.locator(`[data-testid^="clip-"][data-clip="${dstV.id}"]`));
    await page.locator(`[data-testid^="clip-"][data-clip="${dstV.id}"] [data-testid=fx-badge]`).click();
    await page.waitForSelector('[data-testid=fx-stack] [data-testid=fx-row-filter]');
    ok('fx-Abzeichen öffnet „Aktive Effekte“: ' + (await page.locator('[data-testid^=fx-row-]').evaluateAll((els) => els.map((e) => e.dataset.testid.slice(7)).join(', '))));
    await page.click('[data-testid=fx-toggle-filter]');
    pd = await saved();
    let fc = pd.clips.find((c) => c.id === dstV.id);
    fc.bypass?.includes('filter') && fc.filter === srcV.filter && (await page.getAttribute('[data-testid=fx-row-filter]', 'data-on')) === '0'
      ? ok('Filter ausgeschaltet – Einstellung bleibt gespeichert') : fail('fx aus: ' + JSON.stringify({ b: fc.bypass, f: fc.filter }));
    await page.click('[data-testid=fx-toggle-filter]');
    pd = await saved(); fc = pd.clips.find((c) => c.id === dstV.id);
    !fc.bypass ? ok('Filter wieder eingeschaltet') : fail('fx an: ' + JSON.stringify(fc.bypass));
    await closePanel();
    await tl.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    const tlbox = await tl.boundingBox();
    const rowb = await page.locator('[data-row="video:0"]').boundingBox();
    await page.mouse.click(tlbox.x + tlbox.width - 12, rowb.y + rowb.height / 2);
    (await page.locator('[data-testid=handle-l]').count()) === 0 ? ok('Tippen neben den Clip hebt die Auswahl auf (weiße Griffe weg)') : fail('Auswahl bleibt nach Tippen daneben');
    await back();
    // 7) Vorlage: ganzes Projekt speichern, als Sequenz einfügen, rückgängig
    await openPanel('edit'); await page.click('[data-testid=tile-mine]');
    await page.waitForSelector('[data-testid=my-library]');
    await page.fill('[data-testid=tpl-name]', 'Meine Reise');
    await page.click('[data-testid=tpl-save-all]');
    await page.waitForSelector('[data-testid=tpl-mine]');
    const cBefore = (await saved()).clips.length;
    await page.locator('[data-testid=tpl-mine]').first().click();
    const cAfter = (await saved()).clips.length;
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('Control+z');
    const cUndo = (await saved()).clips.length;
    cAfter === cBefore * 2 && cUndo === cBefore ? ok(`Vorlage „Meine Reise“ gespeichert, eingefügt (${cBefore} → ${cAfter} Clips) und rückgängig gemacht`) : fail(`Vorlage: ${cBefore} → ${cAfter} → ${cUndo}`);
    await page.click('[data-testid=mine-manage]');
    await page.screenshot({ path: out + `${DEVICE}-mine.png` });
    await page.click('[data-testid=mine-manage]');
    await closePanel();
    pageErrors.length === fErr0 ? ok('Etappe F ohne Fehler') : fail('Fehler in Etappe F: ' + pageErrors.slice(fErr0).join(' | '));
  }

  step('Schneller ans Ziel: wichtigste Werkzeuge, „Alle“, Suche');
  {
    const nErr0 = pageErrors.length;
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await page.locator('[data-testid=timeline]').evaluate((el) => { el.scrollTop = 0; });
    await selectClip(page.locator('[data-testid=clip-video]').first());
    const direct = await page.locator('[data-testid=bottombar] [data-testid^=tool-clip-]').count();
    await page.click('[data-testid=tool-all]');
    await page.waitForSelector('[data-testid=all-tools]');
    const groups = await page.locator('[data-testid=all-tools] .label').allInnerTexts();
    const allN = await page.locator('[data-testid=all-tools] [data-testid^=all-clip-]').count();
    await page.screenshot({ path: out + `${DEVICE}-alltools.png` });
    await page.click('[data-testid=all-clip-color]');
    await page.waitForSelector('[data-testid=color-panel]');
    direct <= (DEVICE === 'phone' ? 4 : 8) && allN > direct && groups.length >= 3 ? ok(`Leiste: ${direct} wichtigste Werkzeuge direkt, „Alle“: ${allN} in ${groups.length} Gruppen (${groups.join(', ')}) → Farbseite in 2 Tippern`) : fail(`Werkzeuge: direkt ${direct}, alle ${allN}, Gruppen ${groups}`);
    await closePanel();
    // Suche: „Mischpult“ tippen → Enter
    await page.click('[data-testid=search-btn]');
    await page.waitForSelector('[data-testid=palette]');
    await page.fill('[data-testid=palette-input]', 'Mischpult');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=mixer]', { timeout: 5000 }).then(() => ok('Suche „Mischpult“ + Enter öffnet das Mischpult')).catch(() => fail('Suche → Mischpult'));
    await closePanel();
    // Tastatur ⌘K, Alltagswort „Zeitlupe“ → Tempo des Clips
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid=palette]');
    await page.fill('[data-testid=palette-input]', 'zeitlupe');
    const firstCmd = await page.locator('[data-testid^=cmd-]').first().getAttribute('data-testid');
    await page.keyboard.press('Enter');
    await sleep(300);
    const panelTitle = await page.evaluate(() => document.body.innerText.includes('Tempo'));
    firstCmd === 'cmd-clip-speed' && panelTitle ? ok('⌘K + „Zeitlupe“ → Tempo-Werkzeug') : fail(`⌘K Zeitlupe: ${firstCmd}`);
    await closePanel();
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    const emojiTiles = await page.locator('[data-testid=bottombar] .ico svg').count();
    emojiTiles >= 5 ? ok(`Leiste mit Linien-Symbolen (${emojiTiles} Symbole)`) : fail('Symbole in der Leiste: ' + emojiTiles);
    pageErrors.length === nErr0 ? ok('Navigation ohne Fehler') : fail('Fehler bei der Navigation: ' + pageErrors.slice(nErr0).join(' | '));
  }

  step('Etappe G: Pencil-Vorschau, Zeichnen, Multicam, Proxys');
  {
    const gErr0 = pageErrors.length;
    const back = () => page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await back();
    const tlEl = page.locator('[data-testid=timeline]');
    // 1) Pencil schwebt über der Timeline → Vorschau-Linie, Abspielkopf bleibt
    const t0 = +(await tlEl.getAttribute('data-time'));
    const tb = await tlEl.boundingBox();
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid=timeline]');
      el.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'pen', pointerId: 7, buttons: 0, clientX: x, clientY: y, bubbles: true }));
    }, { x: tb.x + tb.width * 0.8, y: tb.y + 60 });
    const skim = await page.waitForSelector('[data-testid=skim-line]', { timeout: 2000 }).then(() => true).catch(() => false);
    const t1 = +(await tlEl.getAttribute('data-time'));
    await page.evaluate(() => document.querySelector('[data-testid=timeline]').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'pen', bubbles: false })));
    skim && t1 === t0 ? ok('Pencil schwebt: Vorschau-Linie mit Zeit, Abspielkopf bleibt stehen') : fail(`Pencil-Hover: Linie ${skim}, Zeit ${t0} → ${t1}`);
    // 2) Zeichnen → Sticker in voller Größe
    pd = await saved();
    const ovBefore = pd.clips.filter((c) => c.track === 'overlay').length;
    const ovIds = new Set(pd.clips.map((c) => c.id));
    await openPanel('edit'); await page.click('[data-testid=tile-draw]');
    await page.waitForSelector('[data-testid=draw-modal]');
    const dc = await page.locator('[data-testid=draw-canvas]').boundingBox();
    const stroke = async (pts) => { await page.mouse.move(dc.x + dc.width * pts[0][0], dc.y + dc.height * pts[0][1]); await page.mouse.down(); for (const [x, y] of pts.slice(1)) await page.mouse.move(dc.x + dc.width * x, dc.y + dc.height * y, { steps: 6 }); await page.mouse.up(); };
    await stroke([[0.2, 0.3], [0.5, 0.25], [0.8, 0.35]]);
    await page.click('[data-testid=brush-neon]');
    await stroke([[0.3, 0.6], [0.5, 0.7], [0.7, 0.6]]);
    await page.click('[data-testid=draw-undo]');
    await stroke([[0.25, 0.65], [0.75, 0.65]]);
    const inked = await page.locator('[data-testid=draw-canvas]').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
    await page.click('[data-testid=draw-done]');
    await page.waitForSelector('[data-testid=draw-modal]', { state: 'detached', timeout: 15000 });
    pd = await saved();
    const ovs = pd.clips.filter((c) => c.track === 'overlay');
    const drawn = ovs.find((c) => !ovIds.has(c.id));
    ovs.length === ovBefore + 1 && inked > 500 && drawn.transform?.scale === 1 && drawn.blend === 'normal' ? ok(`Zeichnen: ${inked} Pixel gezeichnet (Stift, Neon, Rückgängig) → Sticker in voller Bildgröße`) : fail(`Zeichnen: Overlays ${ovBefore} → ${ovs.length}, Pixel ${inked}, ${JSON.stringify(drawn && { t: drawn.transform, b: drawn.blend })}`);
    await back();
    // 3) Multicam: zwei Kameras mit gleichem Ton (B startet 0,8 s später)
    await openPanel('library'); await page.click('[data-testid=tab-user]');
    await page.setInputFiles('[data-testid=user-file-input]', [fx('mcA.webm'), fx('mcB.webm')]);
    for (const n of ['mcA', 'mcB']) { const b = page.locator(`[data-testid=add-asset][title^=${n}]`); await b.first().waitFor({ timeout: 30000 }); await b.first().click(); }
    await closePanel(); await back();
    await openPanel('edit'); await page.click('[data-testid=tile-multicam]');
    await page.waitForSelector('[data-testid=multicam]');
    // nur die beiden Testkameras wählen
    const picks = page.locator('[data-testid=mc-pick]');
    for (let i = 0; i < await picks.count(); i++) {
      const p = picks.nth(i), txt = await p.innerText(), on = /✓/.test(txt);
      if (/mc[AB]/.test(txt) !== on) await p.click();
    }
    await page.click('[data-testid=mc-sync]');
    await page.waitForSelector('[data-testid=mc-angle-1]', { timeout: 60000 });
    const off = await page.locator('[data-testid=mc-angle-1]').innerText();
    const offV = parseFloat((off.match(/([+-]?\d+\.\d+)\s*s/) || [])[1]);
    Math.abs(offV - 0.8) <= 0.05 ? ok(`Multicam: Kamera 2 per Ton synchronisiert (${off.replace(/\s+/g, ' ').trim()})`) : fail('Multicam-Sync: ' + off);
    // Schnitt: Kamera 2 ab ca. 2 s per Leiste, dann Antippen; Ton von Kamera 1
    const bar = await page.locator('[data-testid=mc-bar]').boundingBox();
    await page.mouse.click(bar.x + bar.width * (2 / 6), bar.y + bar.height / 2);
    await page.click('[data-testid=mc-angle-1]');
    await page.mouse.click(bar.x + bar.width * (4 / 6), bar.y + bar.height / 2);
    await page.click('[data-testid=mc-angle-0]');
    await page.screenshot({ path: out + `${DEVICE}-multicam.png` });
    const vBefore = (await saved()).clips.filter((c) => c.track === 'video').length;
    await page.click('[data-testid=mc-done]');
    await page.waitForSelector('[data-testid=multicam]', { state: 'detached' });
    pd = await saved();
    const segs = pd.clips.filter((c) => c.track === 'video' && c.volume === 0).sort((a, b) => a.start - b.start);
    const bSeg = segs.find((c) => Math.abs(c.duration - 2) < 0.1 && c.inPoint > 2.5);
    const voice = pd.clips.filter((c) => c.track === 'voice').at(-1);
    segs.length >= 3 && bSeg && Math.abs(bSeg.inPoint - 2.8) < 0.06 && voice && Math.abs(voice.duration - 6) < 0.1 ? ok(`Multicam-Schnitt übernommen: ${segs.length} Bild-Segmente (Kamera 2 ab Quelle ${bSeg.inPoint.toFixed(2)} s), durchgehender Ton`) : fail(`Multicam-Schnitt: ${JSON.stringify(segs.map((c) => [c.start.toFixed(2), c.duration.toFixed(2), c.inPoint.toFixed(2)]))} Ton ${voice?.duration}`);
    // 4) Proxys erstellen; Vorschau nutzt sie
    await openPanel('edit'); await page.click('[data-testid=tile-project]');
    await page.locator('[data-testid=proxy-make]').scrollIntoViewIfNeeded();
    await page.click('[data-testid=proxy-make]');
    await page.waitForFunction(() => /Proxy/.test(document.body.innerText) && !document.querySelector('[data-testid=proxy-progress]'), null, { timeout: 240000 }).catch(() => {});
    const status = await page.locator('[data-testid=proxy-status]').innerText();
    const [nV, nP] = (status.match(/\d+/g) || []).map(Number);
    await closePanel();
    // Abspielkopf auf ein Multicam-Video stellen → Vorschau muss die Arbeitskopie laden
    await page.keyboard.press('Home'); for (let i = 0; i < Math.round((segs[0].start + 0.3) * 30); i++) await page.keyboard.press('ArrowRight');
    await sleep(1200);
    const proxyEls = await page.evaluate(() => document.querySelectorAll('video[data-proxy="1"]').length);
    nP > 0 && nP === nV && proxyEls > 0 ? ok(`Proxys: ${nP}/${nV} Videos, Vorschau nutzt ${proxyEls} Arbeitskopie(n)`) : fail(`Proxys: ${status}, Vorschau-Elemente ${proxyEls}`);
    pageErrors.length === gErr0 ? ok('Etappe G ohne Fehler') : fail('Fehler in Etappe G: ' + pageErrors.slice(gErr0).join(' | '));
  }

  step('Etappe H: eigene Ordner in der Mediathek');
  {
    const hErr0 = pageErrors.length;
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await openPanel('library'); await page.click('[data-testid=tab-image]');
    page.once('dialog', (d) => d.accept('Urlaub'));
    await page.click('[data-testid=folder-new]');
    await page.waitForSelector('[data-testid=folder-view]');
    await page.click('[data-testid=folder-all]');
    const chip = page.locator('[data-testid=folder-chip]', { hasText: 'Urlaub' });
    const drag = async (from, to) => {
      await page.mouse.move(from.x, from.y); await page.mouse.down();
      await page.mouse.move(from.x + 15, from.y - 15, { steps: 3 });
      // Beim Ziehen erscheinen die Ordner oben über der Vorschau
      const fb = await page.locator('[data-testid=drag-folder]', { hasText: to }).boundingBox({ timeout: 3000 });
      await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2, { steps: 10 });
      const h = await page.locator('[data-testid=drag-hint]').innerText().catch(() => '');
      await page.mouse.up(); await sleep(400);
      return h;
    };
    const th = await page.locator('[data-testid=thumb] [data-testid=add-asset]').first().boundingBox();
    const hint1 = await drag({ x: th.x + th.width / 2, y: th.y + th.height / 2 }, 'Urlaub');
    await closePanel();
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await openPanel('audio'); await page.click('[data-testid=tab-sfx]');
    const ar = await page.locator('[data-testid=audio-row]').first().boundingBox();
    await drag({ x: ar.x + ar.width * 0.45, y: ar.y + ar.height / 2 }, 'Urlaub');
    await page.locator('[data-testid=folder-chip]', { hasText: 'Urlaub' }).click();
    await page.waitForSelector('[data-testid=folder-view]');
    await sleep(300);
    const n2 = await page.locator('[data-testid=folder-item]').count();
    await page.screenshot({ path: out + `${DEVICE}-folder.png` });
    await page.locator('[data-testid=folder-remove]').first().click(); await sleep(300);
    const n1 = await page.locator('[data-testid=folder-item]').count();
    /Urlaub/.test(hint1) && n2 === 2 && n1 === 1 ? ok(`Ordner „Urlaub“: Bild und Sound hineingezogen (${n2}), eins wieder herausgenommen (${n1})`) : fail(`Ordner: Hinweis „${hint1}“, Inhalt ${n2} → ${n1}`);
    page.once('dialog', (d) => d.accept());
    await page.click('[data-testid=folder-delete]');
    await sleep(400);
    const left = await page.locator('[data-testid=folder-chip]').count();
    left === 0 ? ok('Ordner gelöscht (Medien bleiben erhalten)') : fail('Ordner löschen: noch ' + left);
    await closePanel();
    pageErrors.length === hErr0 ? ok('Ordner ohne Fehler') : fail('Fehler bei Ordnern: ' + pageErrors.slice(hErr0).join(' | '));
  }

  step('Format jederzeit ändern (oben im Editor)');
  {
    const box = () => page.locator('[data-testid=preview-canvas]').boundingBox();
    await page.click('[data-testid=format-btn]');
    await page.click('[data-testid=fmt-16\\:9]');
    await sleep(500);
    pd = await saved();
    const b1 = await box();
    pd.width === 1920 && pd.height === 1080 && b1.width > b1.height ? ok(`Format während der Bearbeitung auf 16:9 geändert (Vorschau ${Math.round(b1.width)}×${Math.round(b1.height)})`) : fail(`Format 16:9: ${pd.width}×${pd.height}, Vorschau ${b1.width}×${b1.height}`);
    await page.click('[data-testid=format-btn]');
    await page.click('[data-testid=fmt-auto]');
    await sleep(500);
    pd = await saved();
    Math.min(pd.width, pd.height) === 1080 && pd.width % 2 === 0 && pd.height % 2 === 0 ? ok(`„Wie mein Video“: ${pd.width}×${pd.height}`) : fail(`Wie mein Video: ${pd.width}×${pd.height}`);
    await page.click('[data-testid=format-btn]');
    await page.click('[data-testid=fmt-9\\:16]');
    await sleep(300);
    pd = await saved();
    const b2 = await box();
    pd.width === 1080 && pd.height === 1920 && b2.height > b2.width ? ok('Zurück auf 9:16') : fail('Zurück auf 9:16');
    // Eigenes Seitenverhältnis, Hoch ⇄ Quer, alle Clips füllen / ganz zeigen
    await page.click('[data-testid=format-btn]');
    await page.fill('[data-testid=fmt-custom-a]', '2'); await page.fill('[data-testid=fmt-custom-b]', '3');
    await page.click('[data-testid=fmt-custom-ok]');
    await sleep(400); pd = await saved();
    const lbl = await page.locator('[data-testid=format-btn]').innerText();
    pd.width === 1080 && pd.height === 1620 && /2:3/.test(lbl) ? ok(`Eigenes Format 2:3 → ${pd.width}×${pd.height}`) : fail(`Eigenes Format: ${pd.width}×${pd.height} „${lbl}“`);
    await page.click('[data-testid=format-btn]'); await page.click('[data-testid=fmt-rotate]');
    await sleep(400); pd = await saved();
    pd.width === 1620 && pd.height === 1080 ? ok('Hoch ⇄ Quer: 3:2') : fail(`Drehen: ${pd.width}×${pd.height}`);
    await page.click('[data-testid=format-btn]'); await page.click('[data-testid=fmt-contain]');
    await sleep(400); pd = await saved();
    const vis = pd.clips.filter((c) => c.track === 'video' && c.assetId);
    vis.length && vis.every((c) => c.fit === 'contain') ? ok(`Alle ${vis.length} Bild-Clips „ganz zeigen“`) : fail('Ganz zeigen: ' + JSON.stringify(vis.map((c) => c.fit)));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await sleep(300); pd = await saved();
    pd.width === 1080 && pd.height === 1920 && !pd.clips.some((c) => c.fit === 'contain') ? ok('3× Rückgängig → wieder 9:16, Clips wie vorher') : fail(`Format-Undo: ${pd.width}×${pd.height}`);
  }

  step('Mischpult: Fader, Balance, Solo/Stumm, Pegel, Lautheit angleichen');
  {
    const mixErr0 = pageErrors.length;
    await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
    await openPanel('audio');
    await page.click('[data-testid=open-mixer]');
    await page.waitForSelector('[data-testid=mixer]');
    const keys = (await page.locator('[data-testid^=strip-]').evaluateAll((els) => els.map((e) => e.dataset.testid.slice(6)))).filter((k) => k !== 'master');
    keys.length >= 2 ? ok(`Kanalzüge: ${keys.join(', ')} + Gesamt`) : fail('Kanalzüge ' + keys);
    const k = keys.find((x) => x.startsWith('music')) ?? keys[0];
    const fader = page.locator(`[data-testid="mix-fader-${k}"]`);
    await fader.scrollIntoViewIfNeeded();
    const fb = await fader.boundingBox();
    const y0 = fb.y + fb.height * 0.25; // Griff bei 0 dB
    await page.mouse.move(fb.x + fb.width / 2, y0); await page.mouse.down();
    await page.mouse.move(fb.x + fb.width / 2, y0 + fb.height * 0.3, { steps: 8 }); await page.mouse.up();
    pd = await saved();
    const g = pd.tracks?.[k]?.gain;
    const dbTxt = await page.locator(`[data-testid="mix-db-${k}"]`).innerText();
    g > 0 && g < 0.6 ? ok(`Fader ${k} runtergezogen: ${dbTxt}`) : fail(`Fader ${k}: gain ${g}`);
    await page.locator(`[data-testid="mix-pan-${k}"]`).fill('-0.5');
    await page.click(`[data-testid="mix-solo-${k}"]`);
    pd = await saved();
    pd.tracks?.[k]?.pan === -0.5 && pd.tracks?.[k]?.solo ? ok('Balance links 50 und Solo gesetzt') : fail('Balance/Solo ' + JSON.stringify(pd.tracks?.[k]));
    await page.click(`[data-testid="mix-solo-${k}"]`);
    await page.click(`[data-testid="mix-mute-${keys[0]}"]`); pd = await saved();
    const muted = !!pd.tracks?.[keys[0]]?.muted;
    await page.click(`[data-testid="mix-mute-${keys[0]}"]`);
    muted ? ok('Stumm-Knopf schaltet die Spur') : fail('Stumm');
    // Pegel während der Wiedergabe; Fader ändern, ohne dass die Wiedergabe neu startet
    await page.keyboard.press('Home');
    await page.click('[data-testid=mix-play]');
    let lvl = -Infinity;
    for (let i = 0; i < 20 && !(lvl > -60); i++) { await sleep(150); lvl = parseFloat(await page.locator('[data-meter=master]').getAttribute('data-level')); }
    const t1 = await page.locator('[data-testid=timeline]').evaluate((el) => +el.dataset.time);
    // Bei vielen Kanalzügen kann die Leiste durch die Stumm-Klicks verrutscht sein → Fader neu suchen
    await fader.scrollIntoViewIfNeeded();
    const fb2 = await fader.boundingBox();
    const y2 = fb2.y + fb2.height * 0.25;
    await page.mouse.move(fb2.x + fb2.width / 2, y2 + fb2.height * 0.3); await page.mouse.down();
    await page.mouse.move(fb2.x + fb2.width / 2, y2 + fb2.height * 0.1, { steps: 4 }); await page.mouse.up();
    await sleep(600);
    const t2 = await page.locator('[data-testid=timeline]').evaluate((el) => +el.dataset.time);
    const stillPlaying = (await page.locator('[data-testid=mix-play]').innerText()).includes('Pause');
    await page.click('[data-testid=mix-play]');
    pd = await saved();
    const g2 = pd.tracks?.[k]?.gain ?? 1;
    lvl > -60 ? ok(`Pegelanzeige beim Abspielen: Gesamt ${lvl.toFixed(1)} dBFS`) : fail('Pegel bleibt stumm ' + lvl);
    stillPlaying && t2 > t1 && g2 > g ? ok(`Fader während der Wiedergabe bewegt – läuft weiter (${t1.toFixed(2)} → ${t2.toFixed(2)} s), Lautstärke ${g.toFixed(2)} → ${g2.toFixed(2)}`) : fail(`Fader beim Abspielen: ${t1} → ${t2} ${stillPlaying}, gain ${g} → ${g2}`);
    await page.click('[data-testid=mix-reset]');
    pd = await saved();
    !pd.tracks?.[k]?.gain && pd.masterVolume === 1 ? ok('Alles auf 0 dB zurückgesetzt') : fail('Mischpult zurücksetzen');
    await page.click('[data-testid=lufs-social]');
    await page.click('[data-testid=mix-normalize]');
    await page.waitForFunction(() => /Zuletzt/.test(document.querySelector('[data-testid=mix-lufs]')?.textContent || ''), null, { timeout: 180000 }).catch(() => {});
    pd = await saved();
    const L = pd.loudness?.measured;
    typeof L === 'number' && Math.abs(L + 14) <= 1.5 ? ok(`Lautheit angeglichen: ${L} LUFS (Ziel −14), Gesamt ×${pd.masterVolume}`) : fail('Lautheit ' + JSON.stringify(pd.loudness) + ' ' + pd.masterVolume);
    // F4: Kompressor je Spur – „Stark“ (+10 dB Aufholen) macht die Spur lauter → Lautheit neu angleichen ändert den Gesamt-Regler
    {
      const normalize = async () => {
        await page.click('[data-testid=mix-normalize]');
        await page.waitForFunction(() => document.querySelector('[data-testid=mix-normalize]')?.disabled, null, { timeout: 5000 }).catch(() => {});
        await page.waitForFunction(() => !document.querySelector('[data-testid=mix-normalize]')?.disabled, null, { timeout: 180000 }).catch(() => {});
        await sleep(500);
        return (await saved()).masterVolume;
      };
      // Nur diese Spur hören (Solo), damit die Messung genau ihre Lautheit zeigt
      await page.click(`[data-testid="mix-solo-${k}"]`);
      const m1 = await normalize();
      await page.locator(`[data-testid="comp-ch-${k}"]`).scrollIntoViewIfNeeded();
      await page.click(`[data-testid="comp-ch-${k}"]`);
      await page.click('[data-testid=comp-preset-stark]');
      await page.waitForSelector('[data-testid=comp-curve]');
      await page.locator('[data-testid=comp-ratio]').fill('8');
      pd = await saved();
      const cp = pd.tracks?.[k]?.comp;
      cp?.on && cp.ratio === 8 && cp.makeup === 10 ? ok(`Kompressor auf ${k}: Schwelle ${cp.threshold} dB, ${cp.ratio}:1, +${cp.makeup} dB`) : fail('Kompressor ' + JSON.stringify(cp));
      const m2 = await normalize();
      Math.abs(Math.log10(m2 / m1) * 20) > 1 ? ok(`Kompressor wirkt im gerechneten Ton (Solo ${k}): Gesamt-Regler ${m1} → ${m2} für −14 LUFS`) : fail(`Kompressor ohne Wirkung: ${m1} → ${m2}`);
      await page.click(`[data-testid="mix-solo-${k}"]`);
      await page.click('[data-testid=comp-on]');
      pd = await saved();
      pd.tracks?.[k]?.comp?.on === false ? ok('Kompressor ausgeschaltet') : fail('Kompressor aus');
    }
    await page.screenshot({ path: out + `${DEVICE}-mixer.png` });
    await closePanel();
    pageErrors.length === mixErr0 ? ok('Mischpult ohne Fehler') : fail('Fehler im Mischpult: ' + pageErrors.slice(mixErr0).join(' | '));
  }

  {
    step('KI-Studio: automatischer Schnitt mit Musik, Takt, Zooms, Sounds');
    const kErr0 = pageErrors.length;
    if (await page.locator('[data-testid=tool-back]').isVisible()) await page.click('[data-testid=tool-back]');
    const before = await saved();
    const vBefore = before.clips.filter((c) => c.track === 'video').map((c) => c.id).sort().join();
    await page.click('[data-testid=main-ki]');
    await page.waitForSelector('[data-testid=director]');
    await page.click('[data-testid=dir-style-dynamisch]');
    await page.click('[data-testid=dir-len-15]');
    await page.fill('[data-testid=dir-title]', 'Kreuzfahrt');
    const t0 = Date.now();
    await page.click('[data-testid=dir-run]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 300000 });
    await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    await page.waitForSelector('[data-testid=ki-studio]', { state: 'detached', timeout: 10000 });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    let pd = await saved();
    const vids = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
    const len = vids.reduce((t, c) => t + c.duration, 0);
    const gapless = vids.every((c, i) => !i || Math.abs(c.start - (vids[i - 1].start + vids[i - 1].duration)) < 0.01);
    const music = pd.clips.find((c) => c.track === 'music' && c.ai);
    const title = pd.clips.find((c) => c.track === 'text' && c.ai);
    const sfx = pd.clips.filter((c) => c.track === 'sfx' && c.ai).length;
    const moving = vids.filter((c) => c.keyframes?.length || c.kenBurns).length;
    const trans = vids.filter((c) => c.transitionIn).length;
    vids.length >= 3 && vids.every((c) => c.ai) && gapless && len > 10 && len < 17 ? ok(`KI-Schnitt in ${secs} s: ${vids.length} Szenen lückenlos, ${len.toFixed(1)} s (Ziel 15 s)`) : fail(`KI-Schnitt: ${vids.length} Szenen, ${len.toFixed(1)} s, lückenlos ${gapless}`);
    music && title?.text?.content === 'Kreuzfahrt' ? ok(`Musik „${music.assetId.slice(0, 8)}…“ ${music.duration.toFixed(1)} s, Titel, ${sfx} Whoosh-Sounds`) : fail(`KI-Musik ${!!music}, Titel ${title?.text?.content}`);
    moving >= 2 && trans >= 1 ? ok(`${moving} Szenen mit Zoom/Kamerafahrt, ${trans} Übergänge`) : fail(`Bewegung ${moving}, Übergänge ${trans}`);
    await page.screenshot({ path: out + `${DEVICE}-ki-regie.png` });
    // Zweiter Durchlauf nutzt die gespeicherte Analyse (schnell) und ersetzt den alten KI-Schnitt
    await page.click('[data-testid=main-ki]');
    const t1 = Date.now();
    await page.click('[data-testid=dir-again]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 300000 });
    await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    const secs2 = ((Date.now() - t1) / 1000).toFixed(1);
    pd = await saved();
    const musics = pd.clips.filter((c) => c.track === 'music' && c.ai).length, titles = pd.clips.filter((c) => c.track === 'text' && c.ai).length;
    musics === 1 && titles === 1 ? ok(`Andere Variante in ${secs2} s – alter KI-Schnitt ersetzt, nichts doppelt`) : fail(`Variante: Musik ${musics}, Titel ${titles}`);
    // Zweimal rückgängig → ursprüngliche Timeline wieder da
    await page.click('[data-testid=main-ki]');
    await page.click('[data-testid=dir-undo]'); await page.click('[data-testid=dir-undo]');
    await page.locator('[data-testid=ki-studio]').locator('..').locator('..').locator('button[aria-label=Schließen]').first().click();
    pd = await saved();
    const vAfter = pd.clips.filter((c) => c.track === 'video').map((c) => c.id).sort().join();
    vAfter === vBefore && !pd.clips.some((c) => c.ai) ? ok('Rückgängig stellt die ursprüngliche Timeline exakt wieder her') : fail('KI-Undo: Timeline nicht wie vorher');
    // KI-Regie per Textanweisung: Einstieg + überraschendes Ende, erst Vorschau, Verwerfen ändert nichts
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-regie]');
    await page.fill('[data-testid=dir-brief]', 'Erstelle daraus ein dynamisches 15-Sekunden-TikTok mit einem spannenden Einstieg und einem überraschenden Ende');
    await page.click('[data-testid=dir-brief-run]');
    const und = await page.locator('[data-testid=dir-understood]').innerText();
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 300000 });
    await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    pd = await saved();
    const bvid = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
    const blen = bvid.reduce((t, c) => t + c.duration, 0);
    const hookOk = bvid[0]?.keyframes?.[0]?.scale === 1.22 || bvid[0]?.kenBurns;
    const twistOk = bvid.at(-1)?.transitionIn?.type === 'flashwhite';
    /dynamisch/.test(und) && /15 s/.test(und) && /Einstieg/.test(und) && /Ende/.test(und) && hookOk && twistOk && blen > 10 && blen < 17 ? ok(`KI-Regie per Text: „${und}“ → ${bvid.length} Szenen, ${blen.toFixed(1)} s, Zoom-Einstieg, Blitz zum Schluss`) : fail(`KI-Regie Text: ${und}, Einstieg ${!!hookOk}, Ende ${JSON.stringify(bvid.at(-1)?.transitionIn)}, ${blen} s`);
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-regie]'); await page.click('[data-testid=dir-undo]');
    await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
    pd = await saved();
    !pd.clips.some((c) => c.ai) ? ok('Text-Schnitt mit einem ↶ zurückgenommen') : fail('Text-Schnitt-Undo');
    // Anweisungen auf Deutsch – jede ist ein Rückgängig-Schritt
    const closeKi = () => page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
    const ask = async (q) => {
      const n = await page.locator('[data-testid=cmd-answer]').count();
      await page.fill('[data-testid=cmd-input]', q); await page.click('[data-testid=cmd-send]');
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid=cmd-answer]').length > n, n, { timeout: 120000 });
      const a = await page.locator('[data-testid=cmd-answer]').first().innerText();
      if (await page.locator('[data-testid=plan-bar]').count()) { await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' }); }
      return a;
    };
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-befehl]');
    // Vorschau: Verwerfen ändert nichts, „Als neue Version“ legt ein neues Projekt an, nur gewählte Spuren
    const pv0 = await saved();
    await page.fill('[data-testid=cmd-input]', 'Mach das Video 20 Sekunden lang und die Musik leiser'); await page.click('[data-testid=cmd-send]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 120000 });
    await page.click('[data-testid=plan-details]');
    const pItems = await page.locator('[data-testid=plan-list] li').count();
    await page.click('[data-testid=plan-before]'); await page.click('[data-testid=plan-after]');
    await page.click('[data-testid=plan-discard]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    const pv1 = await saved();
    pItems > 0 && JSON.stringify(pv1.clips) === JSON.stringify(pv0.clips) ? ok(`Vorschau zeigt ${pItems} Änderungen; Verwerfen lässt das Projekt unverändert`) : fail('Vorschau/Verwerfen');
    const nProj = await page.evaluate(async () => (await new Promise((r) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { const t = q.result.transaction('projects').objectStore('projects').count(); t.onsuccess = () => r(t.result); }; })));
    await page.fill('[data-testid=cmd-input]', 'Mach das Video 20 Sekunden lang und die Musik leiser'); await page.click('[data-testid=cmd-send]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 120000 });
    await page.click('[data-testid=plan-new]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    // neue Version prüfen und wieder entfernen (damit die folgenden Tests das geöffnete Projekt lesen)
    const nv = await page.evaluate(async () => (await new Promise((r) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { const st = q.result.transaction('projects', 'readwrite').objectStore('projects'); const g = st.getAll(); g.onsuccess = () => { const all = g.result.sort((a, b) => b.updatedAt - a.updatedAt); st.delete(all[0].id); r({ n: all.length, name: all[0].name, clips: all[0].data.clips.length }); }; }; })));
    const nProj2 = nv.n;
    const pv2 = await saved();
    nProj2 === nProj + 1 && /–/.test(nv.name) && nv.clips !== pv0.clips.length && JSON.stringify(pv2.clips) === JSON.stringify(pv0.clips) ? ok('„Als neue Version“: neues Projekt angelegt, aktuelles unverändert') : fail(`Neue Version: ${nProj} → ${nProj2}, Clips ${pv0.clips.length} → ${pv2.clips.length}, diff ${pv2.clips.filter((c) => JSON.stringify(c) !== JSON.stringify(pv0.clips.find((x) => x.id === c.id))).map((c) => c.track + ':' + JSON.stringify(c).slice(0, 200)).join(' | ')}`);
    await page.fill('[data-testid=cmd-input]', 'Mach das Video 20 Sekunden lang und die Musik leiser'); await page.click('[data-testid=cmd-send]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 120000 });
    await page.click('[data-testid=plan-scope-video]'); await page.click('[data-testid=plan-apply]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    const pv3 = await saved();
    JSON.stringify(pv3.clips.filter((c) => c.track === 'video')) === JSON.stringify(pv0.clips.filter((c) => c.track === 'video')) && pv3.clips.some((c) => c.track === 'music' && c.ai) && !pv0.clips.some((c) => c.track === 'music' && c.ai) ? ok('Nur gewählte Spuren übernommen (Musik ja, Video nein)') : fail('Spur-Auswahl');
    await page.click('[data-testid=cmd-undo]');
    JSON.stringify((await saved()).clips) === JSON.stringify(pv0.clips) ? ok('Übernommene Vorschau mit einem ↶ zurückgenommen') : fail('Plan-Undo');
    const a1 = await ask('Mach das Video 20 Sekunden lang und die Musik leiser');
    pd = await saved();
    const v20 = pd.clips.filter((c) => c.track === 'video').reduce((t, c) => t + c.duration, 0);
    const mv = pd.clips.find((c) => c.track === 'music' && c.ai)?.volume;
    Math.abs(v20 - 20) < 2.5 && mv < 0.56 ? ok(`Anweisung „20 Sekunden + Musik leiser“: ${v20.toFixed(1)} s, Musik ${mv} (${a1})`) : fail(`Anweisung 1: ${v20} s, Musik ${mv}, ${a1}`);
    const d2 = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start)[1].duration;
    const a2 = await ask('Szene 2 um 1 Sekunde kürzer');
    pd = await saved();
    const d2b = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start)[1].duration;
    Math.abs(d2 - 1 - d2b) < 0.01 || (d2 <= 1.3 && d2b <= 0.31) ? ok(`„Szene 2 kürzer“: ${d2.toFixed(2)} → ${d2b.toFixed(2)} s, Rest rückt nach`) : fail(`Szene 2: ${d2} → ${d2b} (${a2})`);
    const a3 = await ask('blablub');
    /Nicht verstanden/.test(a3) ? ok('Unbekannte Anweisung → freundliche Rückmeldung, nichts geändert') : fail('Unbekannt: ' + a3);
    await page.click('[data-testid=cmd-undo]'); await page.click('[data-testid=cmd-undo]');
    await closeKi();
    pd = await saved();
    pd.clips.filter((c) => c.track === 'video').map((c) => c.id).sort().join() === vBefore ? ok('Zwei Anweisungen mit zweimal ↶ vollständig zurückgenommen') : fail('Anweisungen-Undo');
    // Timeline-Copilot: gezielte Änderungen an der bestehenden Timeline
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-befehl]');
    const len0 = (pd.clips.filter((c) => c.track === 'video')).reduce((t, c) => t + c.duration, 0);
    const c1 = await ask('Kürze die ersten 2 Sekunden');
    pd = await saved();
    const len1 = pd.clips.filter((c) => c.track === 'video').reduce((t, c) => t + c.duration, 0);
    Math.abs(len0 - 2 - len1) < 0.05 ? ok(`Copilot „Kürze die ersten 2 Sekunden“: ${len0.toFixed(1)} → ${len1.toFixed(1)} s (${c1})`) : fail(`Copilot Kürzen: ${len0} → ${len1} (${c1})`);
    const tr0 = pd.clips.filter((c) => c.track === 'video' && c.transitionIn).sort((a, b) => a.start - b.start);
    if (tr0.length) {
      const c2 = await ask('Den ersten Übergang weicher');
      const tr1 = (await saved()).clips.find((c) => c.id === tr0[0].id)?.transitionIn;
      tr1 && tr1.duration >= tr0[0].transitionIn.duration ? ok(`Copilot „ersten Übergang weicher“: ${tr0[0].transitionIn.type} ${tr0[0].transitionIn.duration} → ${tr1.type} ${tr1.duration} s`) : fail(`Copilot Übergang: ${JSON.stringify(tr1)} (${c2})`);
    } else ok('(keine Übergänge für Copilot-Test)');
    await page.fill('[data-testid=cmd-input]', 'Zweite Version mit schnellerem Schnitt'); await page.click('[data-testid=cmd-send]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 120000 });
    const prefNew = await page.locator('[data-testid=plan-new]').getAttribute('class');
    await page.click('[data-testid=plan-new]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
    const nv2 = await page.evaluate(async () => (await new Promise((r) => { const q = indexedDB.open('seacut'); q.onsuccess = () => { const st = q.result.transaction('projects', 'readwrite').objectStore('projects'); const g = st.getAll(); g.onsuccess = () => { const all = g.result.sort((a, b) => b.updatedAt - a.updatedAt); st.delete(all[0].id); r(all[0].name); }; }; })));
    /opt-on/.test(prefNew) && /Zweite Version/.test(nv2) ? ok(`Copilot „Zweite Version …“: als neues Projekt gespeichert („${nv2}“)`) : fail(`Copilot Version: ${prefNew} ${nv2}`);
    await page.click('[data-testid=cmd-undo]'); if (tr0.length) await page.click('[data-testid=cmd-undo]');
    await closeKi();
    pd = await saved();
    pd.clips.filter((c) => c.track === 'video').map((c) => c.id).sort().join() === vBefore ? ok('Copilot-Änderungen zurückgenommen') : fail('Copilot-Undo');
    // Video aus Skript: passende Bilder je Satz + Untertitel
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-voice]');
    await page.fill('[data-testid=vo-script]', 'Heute legt unser Schiff ab. Draußen nur Meer und Wellen. Am Abend tanzen wir.');
    await page.click('[data-testid=vo-run]');
    await page.waitForSelector('[data-testid=ki-studio]', { state: 'detached', timeout: 300000 });
    pd = await saved();
    const subs = pd.clips.filter((c) => c.autoSub).length, bro = pd.clips.filter((c) => c.track === 'video' && c.ai).length;
    const vs = pd.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
    subs >= 3 && bro >= 3 && vs[0].start === 0 && vs.every((c, i) => !i || Math.abs(c.start - vs[i - 1].start - vs[i - 1].duration) < 0.01) ? ok(`Video aus Skript: ${bro} Bilder/Clips passend zu 3 Sätzen, ${subs} Untertitel`) : fail(`Skript-Video: ${bro} Clips, ${subs} Untertitel`);
    await page.screenshot({ path: out + `${DEVICE}-ki-skript.png` });
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-befehl]'); await page.click('[data-testid=cmd-undo]'); await closeKi();
    pd = await saved();
    pd.clips.filter((c) => c.track === 'video').map((c) => c.id).sort().join() === vBefore && !pd.clips.some((c) => c.ai) ? ok('Skript-Video rückgängig gemacht') : fail('Skript-Undo');
    pageErrors.length === kErr0 ? ok('KI-Studio ohne Fehler') : fail('Fehler im KI-Studio: ' + pageErrors.slice(kErr0).join(' | '));
  }

  {
    step('Teleprompter & Aufnahme-Studio: Abschnitte, Pause/Weiter, Kamera, Versuche, Timeline');
    const pErr0 = pageErrors.length;
    if (await page.locator('[data-testid=tool-back]').isVisible()) await page.click('[data-testid=tool-back]');
    await openPanel('edit'); await page.click('[data-testid=tile-prompter]');
    await page.waitForSelector('[data-testid=prompter]');
    await page.fill('[data-testid=prompter-script]', 'Im Jahr 1912 stach ein Schiff in See.\n\nNiemand ahnte, was in der Nacht geschehen würde.');
    await page.click('[data-testid=prompter-save]');
    await page.waitForSelector('[data-testid=prompter-rec]:not([disabled])', { timeout: 15000 });
    const recOne = async (pauseIt) => {
      await page.click('[data-testid=prompter-rec]');
      await page.waitForSelector('[data-testid=prompter-stop]', { timeout: 10000 });
      await page.waitForTimeout(1200);
      if (pauseIt) { await page.click('[data-testid=prompter-pause]'); await page.waitForTimeout(500); await page.click('[data-testid=prompter-resume]'); await page.waitForTimeout(700); }
      await page.click('[data-testid=prompter-stop]');
      await page.waitForSelector('[data-testid=prompter-rec]', { timeout: 30000 });
    };
    await recOne(true);
    let prog = await page.locator('[data-testid=prompter-progress]').innerText();
    /^1\/2/.test(prog) ? ok(`Abschnitt 1 aufgenommen (mit Pause/Weiter): ${prog}`) : fail('Teleprompter-Fortschritt: ' + prog);
    // Abschnitt 2 mit Kamera, zweimal (zwei Versuche)
    await page.check('[data-testid=prompter-camera]');
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid=prompter-cam]'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
    const camOn = await page.locator('[data-testid=prompter-cam]').evaluate((v) => v.videoWidth > 0).catch(() => false);
    camOn ? ok('Kamera-Vorschau im Teleprompter') : fail('Kamera-Vorschau fehlt');
    await recOne(false);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === '‹'); b?.click(); });
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === '›'); b?.click(); });
    await recOne(false);
    prog = await page.locator('[data-testid=prompter-progress]').innerText();
    let pd = await saved();
    const secs = pd.prompter?.sections ?? [];
    /^2\/2/.test(prog) && secs[1]?.takes.length === 2 && secs[1].takes[0].kind === 'video' ? ok(`2/2 Abschnitte, Abschnitt 2 mit ${secs[1].takes.length} Kamera-Versuchen`) : fail(`Takes: ${prog} ${JSON.stringify(secs.map((s) => s.takes.map((t) => t.kind)))}`);
    await page.click('[data-testid=prompter-place]');
    await page.waitForSelector('[data-testid=prompter]', { state: 'detached', timeout: 60000 });
    pd = await saved();
    const tk = pd.clips.filter((c) => c.take);
    tk.length === 2 && tk.some((c) => c.track === 'voice') && tk.some((c) => c.track === 'video') ? ok('Aufnahmen in der Timeline: Ton auf Voiceover-Spur, Kamera-Aufnahme im Bild') : fail('Takes in Timeline: ' + JSON.stringify(tk.map((c) => c.track)));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    pd = await saved();
    !pd.clips.some((c) => c.take) ? ok('Rückgängig entfernt die Teleprompter-Clips (Aufnahmen bleiben gespeichert)') : fail('Teleprompter-Undo');
    pageErrors.length === pErr0 ? ok('Teleprompter ohne Fehler') : fail('Fehler im Teleprompter: ' + pageErrors.slice(pErr0).join(' | '));

    step('Story Factory: Skript → Produktionsplan → Quellen → Video');
    const sErr0 = pageErrors.length;
    await closePanel(); await openPanel('edit'); await page.click('[data-testid=tile-story]');
    await page.waitForSelector('[data-testid=story]');
    await page.click('[data-testid=story-topic-geschichte]');
    await page.fill('[data-testid=story-title]', 'Die Nacht auf dem Meer');
    await page.fill('[data-testid=story-script]', 'Im April 1912 stach ein riesiges Schiff in See. Über 2200 Menschen waren an Bord.\n\nDas Meer war ruhig und die Sonne ging langsam unter.\n\nPlötzlich ein Krach in der Nacht! Panik brach aus.');
    await page.click('[data-testid=story-plan]');
    await page.waitForSelector('[data-testid=story-scene-2]', { timeout: 20000 });
    const nSc = await page.locator('[data-testid^=story-scene-]').count();
    const facts = await page.locator('[data-testid=story-facts]').innerText();
    nSc === 3 && /Quelle/.test(facts) ? ok(`Plan mit ${nSc} Szenen, Fakten-Hinweis: ${facts.slice(0, 60)}…`) : fail(`Story-Plan: ${nSc} Szenen, ${facts}`);
    await page.fill('[data-testid=story-source-0]', 'https://de.wikipedia.org/wiki/Titanic');
    await page.locator('[data-testid=story-scene-2] input[type=checkbox]').check();
    const facts2 = await page.locator('[data-testid=story-facts]').innerText();
    /Alle/.test(facts2) ? ok('Quelle eingetragen – keine offenen Behauptungen mehr') : fail('Quellen-Status: ' + facts2);
    await page.click('[data-testid=story-next]');
    await page.click('[data-testid=story-produce]');
    await page.waitForSelector('[data-testid=story]', { state: 'detached', timeout: 90000 });
    pd = await saved();
    const vids = pd.clips.filter((c) => c.track === 'video');
    const subs = pd.clips.filter((c) => c.autoSub);
    const ill = pd.clips.some((c) => c.text && /Illustration/.test(c.text?.content ?? ''));
    const src = pd.clips.some((c) => c.text && /wikipedia/.test(c.text?.content ?? ''));
    pd.story?.scenes?.length === 3 && vids.length >= 3 && subs.length > 0 ? ok(`Video produziert: ${vids.length} Bild-Clips, ${subs.length} Untertitel, Musik: ${pd.clips.some((c) => c.track === 'music')}`) : fail('Story-Produktion: ' + JSON.stringify({ sc: pd.story?.scenes?.length, v: vids.length, s: subs.length }));
    ill && src ? ok('Illustration gekennzeichnet, Quellen-Einblendung am Ende') : fail(`Kennzeichnung: Illustration ${ill}, Quelle ${src}`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    pd = await saved();
    !pd.clips.some((c) => c.autoSub) ? ok('Rückgängig nimmt die Story-Produktion zurück') : fail('Story-Undo');
    // Video aus einem Satz: KI-Antwort im Test fest vorgegeben (kein Grafikchip im Test-Browser); Material-Suche, Schnitt, Untertitel, Musik echt
    await page.evaluate(() => { globalThis.__llmMock = (m) => /ANDERE Version/.test(m[1].content) && /Ein Morgen am Meer/.test(m[1].content) ? 'TITEL: Wellen im Abendlicht\nSTIMMUNG: episch\nSZENE: Am Abend leuchtet das Meer golden. | BILD: meer, abend, sunset\nSZENE: Die letzten Wellen glitzern im Licht. | BILD: wellen, licht, waves' : (/30 Sekunden/.test(m[1].content) && /Natur/.test(m[1].content) ? 'TITEL: Ein Morgen am Meer\nSTIMMUNG: ruhig\nSZENE: Die Sonne geht langsam über dem Meer auf. | BILD: meer, sonne, sea\nSZENE: Wellen rollen sanft an den Strand. | BILD: wellen, strand, waves\nSZENE: Ein neuer Tag beginnt ganz ruhig. | BILD: himmel, natur, sky' : 'falscher Prompt'); });
    if (!(await page.locator('[data-testid=tile-story]').count())) { await closePanel(); await openPanel('edit'); }
    await page.click('[data-testid=tile-story]');
    await page.waitForSelector('[data-testid=story]');
    if (await page.locator('[data-testid=auto-brief]').count() === 0) await page.click('[data-testid=story-step-skript]');
    await page.fill('[data-testid=auto-brief]', 'Ein ruhiger Morgen am Meer');
    await page.fill('[data-testid=auto-material]', 'Natur, Meer');
    await page.selectOption('[data-testid=auto-secs]', '30');
    await page.click('[data-testid=auto-go]');
    await page.waitForSelector('[data-testid=story]', { state: 'detached', timeout: 90000 });
    pd = await saved();
    const aSubs = pd.clips.filter((c) => c.autoSub).length, aVids = pd.clips.filter((c) => c.track === 'video').length;
    pd.story?.title === 'Ein Morgen am Meer' && pd.story.scenes.length === 3 && pd.story.scenes[0].search.includes('sea') && aVids >= 3 && aSubs > 0
      ? ok(`Video aus einem Satz: „${pd.story.title}“, ${pd.story.scenes.length} Szenen, ${aVids} Bild-Clips, ${aSubs} Untertitel, Musik ${pd.story.scenes[0].mood}`)
      : fail('Auto-Video ' + JSON.stringify({ t: pd.story?.title, n: pd.story?.scenes?.length, aVids, aSubs }));
    // „Andere Version“: Auftrag bleibt gemerkt, neue Fassung ersetzt die alte (nicht doppelt)
    if (!(await page.locator('[data-testid=tile-story]').count())) { await closePanel(); await openPanel('edit'); }
    await page.click('[data-testid=tile-story]');
    await page.waitForSelector('[data-testid=story]');
    if (await page.locator('[data-testid=auto-brief]').count() === 0) await page.click('[data-testid=story-step-skript]');
    const remembered = await page.inputValue('[data-testid=auto-brief]');
    await page.click('[data-testid=auto-again]');
    await page.waitForSelector('[data-testid=story]', { state: 'detached', timeout: 90000 });
    pd = await saved();
    const bVids = pd.clips.filter((c) => c.track === 'video').length;
    remembered === 'Ein ruhiger Morgen am Meer' && pd.story?.title === 'Wellen im Abendlicht' && pd.story.scenes.length === 2 && bVids >= 2 && bVids < aVids + 2
      ? ok(`Andere Version: „${pd.story.title}“, ${pd.story.scenes.length} Szenen, ersetzt die alte (${bVids} Bild-Clips)`)
      : fail('Andere Version ' + JSON.stringify({ remembered, t: pd.story?.title, bVids, aVids }));
    await page.evaluate(() => { delete globalThis.__llmMock; });
    let undos = 0;
    for (; undos < 8; undos++) { await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await sleep(300); pd = await saved(); if (!pd.clips.some((c) => c.autoSub)) break; }
    await page.keyboard.press('Home'); // Abspielkopf wieder an den Anfang (Folgetest nimmt den Clip unter dem Kopf)
    !pd.clips.some((c) => c.autoSub) ? ok(`Auto-Video rückgängig (${undos + 1} Schritt${undos ? 'e' : ''})`) : fail('Auto-Video lässt sich nicht rückgängig machen');
    pageErrors.length === sErr0 ? ok('Story Factory ohne Fehler') : fail('Fehler in Story Factory: ' + pageErrors.slice(sErr0).join(' | '));

    step('Smart Asset Finder: Satzsuche, ähnliche Aufnahmen');
    await closePanel(); await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-finder]');
    await page.waitForSelector('[data-testid=finder-status]');
    await page.waitForFunction(() => /von \d+/.test(document.querySelector('[data-testid=finder-status]')?.textContent || ''));
    const fStat = await page.locator('[data-testid=finder-status]').innerText();
    const noModel = await page.locator('[data-testid=finder-nomodel]').count();
    noModel ? ok(`Ohne Bild-KI: klarer Hinweis aufs Download-Center (${fStat.trim()})`) : fail('Finder: Hinweis fehlt');
    // Fingerabdrücke wie von der Bild-KI simulieren (Test läuft offline ohne Modell): Clip 1 und ein ähnlicher Clip
    const fIds = await page.evaluate(async () => new Promise((res) => {
      const r = indexedDB.open('seacut');
      r.onsuccess = () => {
        const tx = r.result.transaction(['projects', 'embeds'], 'readwrite');
        const g = tx.objectStore('projects').getAll();
        g.onsuccess = () => {
          const p = g.result.sort((a, b) => b.updatedAt - a.updatedAt)[0];
          const ids = [...new Set(p.data.clips.filter((c) => c.track === 'video' && c.assetId).sort((a, b) => a.start - b.start).map((c) => c.assetId))];
          const vec = (k) => { const v = Array.from({ length: 512 }, (_, i) => Math.sin(i * (k + 1)) + (k < 2 ? Math.cos(i) * 3 : 0)); const n = Math.hypot(...v); return v.map((x) => x / n); };
          ids.forEach((id, k) => tx.objectStore('embeds').put({ assetId: id, v: vec(k), model: 'test', at: Date.now() }));
          tx.oncomplete = () => res(ids);
        };
      };
    }));
    await page.click('[data-testid=ki-tab-befehl]'); await page.click('[data-testid=ki-tab-finder]');
    await page.waitForFunction(() => /^[1-9]/.test(document.querySelector('[data-testid=finder-status]')?.textContent?.trim() || ''));
    await page.click('[data-testid=finder-like-clip]');
    await page.waitForSelector('[data-testid=finder-results]');
    const fHits = await page.locator('[data-testid=finder-hit]').count();
    const fTitle = await page.locator('[data-testid=finder-results] .font-semibold').innerText();
    fIds.length >= 2 && fHits >= 1 ? ok(`„Ähnliche Aufnahmen“: ${fTitle}`) : fail(`Ähnliche: ${fIds.length} Medien, ${fHits} Treffer`);
    const nClips = (await saved()).clips.length;
    await page.locator('[data-testid=finder-add]').first().click();
    (await saved()).clips.length === nClips + 1 ? ok('Treffer mit einem Tipp in die Timeline gelegt') : fail('Finder → Timeline');
    await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    (await saved()).clips.length === nClips ? ok('Wieder entfernt (↶)') : fail('Finder-Undo');
    await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const tx = r.result.transaction('embeds', 'readwrite'); tx.objectStore('embeds').clear(); tx.oncomplete = res; }; }));
    step('Creator Memory: Mein Stil lernen, vergessen, anwenden, löschen');
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-memory]');
    await page.click('[data-testid=mem-learn]');
    await page.waitForFunction(() => /Gelernt aus [1-9]/.test(document.querySelector('[data-testid=mem-count]')?.textContent || ''));
    const mCount = await page.locator('[data-testid=mem-count]').innerText();
    const mCats = await page.locator('[data-testid^=mem-cat-]').count();
    mCats >= 2 ? ok(`Mein Stil: ${mCount}, ${mCats} Bereiche (${(await page.locator('[data-testid^=mem-cat-] .text-xs.text-slate-400').allInnerTexts()).join(', ')})`) : fail(`Memory: ${mCount}, ${mCats}`);
    const trCat = page.locator('[data-testid=mem-cat-transitions]');
    if (await trCat.count()) {
      const first = await trCat.locator('.truncate').first().innerText();
      await trCat.locator('[data-testid=mem-forget]').first().click();
      await page.waitForFunction((f) => !Array.from(document.querySelectorAll('[data-testid=mem-cat-transitions] .truncate')).some((e) => e.textContent === f), first);
      ok(`Eintrag „${first}“ vergessen`);
    }
    await page.click('[data-testid=mem-apply]');
    await page.waitForTimeout(800);
    if (await page.locator('[data-testid=plan-bar]').count()) {
      const pn = await page.locator('[data-testid=plan-bar] .text-xs.text-slate-400').first().innerText();
      await page.click('[data-testid=plan-discard]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
      ok(`„Meinen Stil anwenden“ zeigt Vorschau (${pn}), verworfen`);
      await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-memory]');
    } else ok('Projekt nutzt den Stil schon');
    page.once('dialog', (d) => d.accept());
    await page.click('[data-testid=mem-wipe]');
    await page.waitForSelector('[data-testid=mem-empty]');
    ok('Gedächtnis komplett gelöscht');
    await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
    step('Projekt-Check: Prüfen, Reparatur als Vorschau, TikTok-Rand');
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-doctor]');
    await page.waitForSelector('[data-testid=doc-score]', { timeout: 60000 });
    const dScore = await page.locator('[data-testid=doc-score]').innerText();
    const dIssues = await page.locator('[data-testid^=doc-issue-]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-level')}:${e.getAttribute('data-testid').slice(10)}`));
    ok(`Projekt-Check: ${dScore} Punkte – ${dIssues.join(', ') || 'keine Befunde'}`);
    const dFix = page.locator('[data-testid^=doc-fix-]:not([data-testid=doc-fix-all]):not([data-testid=doc-fix-loud]):not([data-testid=doc-fix-clip])').first();
    if (await dFix.count()) {
      const fl = await dFix.innerText();
      const before = JSON.stringify((await saved()).clips);
      await dFix.click();
      const r = await Promise.race([page.waitForSelector('[data-testid=plan-bar]', { timeout: 15000 }).then(() => 'plan', () => null), waitToast(/Nichts zu ändern/).then(() => 'none', () => null)]);
      if (r === 'plan') {
        JSON.stringify((await saved()).clips) === before ? ok(`„${fl}“ erscheint als Vorschau, Projekt unverändert`) : fail('Reparatur ohne Vorschau');
        await page.click('[data-testid=plan-discard]'); await page.waitForSelector('[data-testid=plan-bar]', { state: 'detached' });
        await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-doctor]');
        await page.waitForSelector('[data-testid=doc-score]', { timeout: 60000 });
      } else ok(`„${fl}“: nichts zu ändern`);
    }
    await page.click('[data-testid=doc-safezones]');
    const pdz = await saved();
    if (pdz.height > pdz.width) {
      await page.waitForSelector('[data-testid=safe-zones]');
      const hTik = await page.locator('[data-testid=safe-zones] > div').nth(1).boundingBox();
      await page.click('[data-testid=safe-platform]'); await page.waitForSelector('[data-testid=safe-platform]:has-text("Instagram")');
      const hIg = await page.locator('[data-testid=safe-zones] > div').nth(1).boundingBox();
      hIg.height > hTik.height + 5 ? ok(`Sicherheitsbereiche je Plattform: unten TikTok ${Math.round(hTik.height)} px → Instagram ${Math.round(hIg.height)} px`) : fail('Safe-Zone Instagram ' + JSON.stringify({ hTik, hIg }));
      await page.click('[data-testid=safe-platform]'); await page.click('[data-testid=safe-platform]');
    }
    else ok(`Querformat (${pdz.width}×${pdz.height}): TikTok-Rand bewusst nicht eingeblendet`);
    await page.click('[data-testid=safe-zones-off]');
    await page.waitForSelector('[data-testid=safe-zones-off]', { state: 'detached' });
    ok('TikTok-Rand wieder ausgeblendet');
    step('KI-Assistent (Vorschläge / Teilautomatisch) + Ton einzeln exportieren');
    const aErr0 = pageErrors.length;
    await closePanel(); await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-assist]');
    await page.click('[data-testid=assist-scan]');
    await page.waitForSelector('[data-testid=assist-list], [data-testid=assist-none]', { timeout: 60000 });
    const nSug = await page.locator('[data-testid=assist-list] [data-testid=assist-apply]').count();
    const sugTitles = await page.locator('[data-testid=assist-list] .font-semibold').allInnerTexts();
    nSug > 0 ? ok(`Assistent: ${nSug} Vorschläge – ${sugTitles.join(' · ')}`) : fail('Assistent ohne Vorschläge');
    const clipsBefore = (await saved()).clips.length;
    const hook = page.locator('[data-testid=assist-hook] [data-testid=assist-apply]');
    if (await hook.count()) {
      await hook.click();
      await page.waitForSelector('[data-testid=plan-bar]', { timeout: 20000 }); await page.click('[data-testid=plan-apply]');
      await page.waitForSelector('[data-testid=assist-hook] .text-ok', { timeout: 20000 });
      pd = await saved();
      pd.clips.length === clipsBefore + 1 ? ok('Vorschlag „Titel in den ersten Sekunden“ angewendet') : fail('Assistent-Anwenden');
      await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
      pd = await saved();
      pd.clips.length === clipsBefore ? ok('Assistent-Änderung rückgängig gemacht') : fail('Assistent-Undo');
    } else { ok('(kein Titel-Vorschlag nötig)'); await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click(); }
    // Übergänge an harten Schnitten (falls vorgeschlagen) anwenden und rückgängig machen
    await page.click('[data-testid=main-ki]'); await page.click('[data-testid=ki-tab-assist]'); await page.click('[data-testid=assist-scan]');
    await page.waitForSelector('[data-testid=assist-list], [data-testid=assist-none]', { timeout: 60000 });
    const tr = page.locator('[data-testid=assist-trans] [data-testid=assist-apply]');
    if (await tr.count()) {
      const before = (await saved()).clips.filter((c) => c.transitionIn).length;
      await tr.click(); await page.waitForSelector('[data-testid=plan-bar]', { timeout: 20000 }); await page.click('[data-testid=plan-apply]');
      await page.waitForSelector('[data-testid=assist-trans] .text-ok', { timeout: 20000 });
      const after = (await saved()).clips.filter((c) => c.transitionIn).length;
      after > before ? ok(`Assistent: Übergänge an harten Schnitten gesetzt (${before} → ${after})`) : fail('Übergänge-Vorschlag');
      await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
      (await saved()).clips.filter((c) => c.transitionIn).length === before ? ok('Übergänge rückgängig') : fail('Übergänge-Undo');
    } else { ok('(keine harten Schnitte)'); await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click(); }
    await closePanel(); await page.click('[data-testid=export]');
    await page.waitForSelector('[data-testid=stems]');
    (await page.locator('[data-testid=export-format]').count()) ? ok('Format lässt sich auch noch im Export wählen') : fail('Format-Auswahl im Export fehlt');
    await page.click('[data-testid=stem-mix]');
    await page.waitForFunction(() => !!window.__lastStem, null, { timeout: 60000 }).catch(() => {});
    const stem = await page.evaluate(() => window.__lastStem);
    stem?.size > 10000 && /Gesamter Ton\.wav$/.test(stem.name) ? ok(`Ton als WAV exportiert: ${stem.name} (${Math.round(stem.size / 1024)} KB)`) : fail('WAV-Export: ' + JSON.stringify(stem));
    await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click();
    pageErrors.length === aErr0 ? ok('Assistent & WAV ohne Fehler') : fail('Fehler Assistent/WAV: ' + pageErrors.slice(aErr0).join(' | '));

    step('Kamera-Studio: zweites Gerät als Kamera (QR-Kopplung, Livebild, Aufnahme, Übertragung)');
    const cErr0 = pageErrors.length;
    await closePanel(); await openPanel('edit'); await page.click('[data-testid=tile-camera]');
    await page.click('[data-testid=cam-role-host]');
    await page.waitForSelector('[data-testid=cam-offer][data-code]', { timeout: 20000 });
    const offerUrl = await page.getAttribute('[data-testid=cam-offer]', 'data-code');
    ok(`Kopplungs-QR erzeugt (${offerUrl.length} Zeichen Link)`);
    // Chromiums Flugmodus-Simulation sperrt auch lokale WebRTC-Verbindungen. Auf dem Schiff gibt es kein Internet,
    // aber WLAN/Hotspot zwischen den Geräten – das bildet hier „online“ nach (Verbindung bleibt lokal, siehe external-Prüfung).
    await ctx.setOffline(false);
    const cam = await ctx.newPage();
    const camErrors = []; cam.on('pageerror', (e) => camErrors.push(String(e.message || e)));
    cam.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u); });
    await cam.goto(offerUrl);
    await cam.waitForSelector('[data-testid=cam-answer-qr][data-code]', { timeout: 20000 });
    const ans = await cam.getAttribute('[data-testid=cam-answer-qr]', 'data-code');
    await page.fill('[data-testid=cam-answer]', ans);
    await page.click('[data-testid=cam-answer-ok]');
    await page.waitForSelector('[data-testid=cam-live]', { timeout: 20000 });
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid=cam-remote]'); return v && v.videoWidth > 0; }, null, { timeout: 20000 }).catch(() => {});
    const rw = await page.locator('[data-testid=cam-remote]').evaluate((v) => `${v.videoWidth}×${v.videoHeight}`);
    /^[1-9]/.test(rw) ? ok(`Verbunden, Livebild der Kamera auf dem Bildschirm-Gerät (${rw})`) : fail('Kein Livebild: ' + rw);
    pd = await saved();
    const vBefore = pd.clips.filter((c) => c.track === 'video').length;
    await page.click('[data-testid=cam-rec]');
    await page.waitForSelector('[data-testid=cam-rec-on]', { timeout: 10000 });
    await page.waitForTimeout(2500);
    await page.click('[data-testid=cam-rec]');
    await page.waitForSelector('[data-testid=cam-take][data-done="1"]', { timeout: 60000 });
    const takeTxt = await page.locator('[data-testid=cam-take]').first().innerText();
    pd = await saved();
    const vAfter = pd.clips.filter((c) => c.track === 'video').length;
    vAfter === vBefore + 1 ? ok(`Aufnahme ferngesteuert, übertragen und in die Timeline gelegt: ${takeTxt.replace(/\s+/g, ' ')}`) : fail(`Kamera-Aufnahme in Timeline: ${vBefore} → ${vAfter} (${takeTxt})`);
    await page.click('[data-testid=cam-res-720]');
    await page.waitForTimeout(1500);
    ok('Auflösung umgeschaltet (720p) – ' + (await page.locator('[data-testid=cam-live] .chip').nth(1).innerText().catch(() => '?')));
    await cam.close();
    await ctx.setOffline(true);
    await page.locator('[data-testid=camera-studio] button[aria-label=Schließen]').click();
    const errs = pageErrors.slice(cErr0).concat(camErrors);
    errs.length === 0 ? ok('Kamera-Studio ohne Fehler') : fail('Fehler im Kamera-Studio: ' + errs.join(' | '));
  }

  if (DEVICE === 'tablet') {
    step('Profi-Modus (Desktop-Layout)');
    await page.click('[data-testid=mode-pro]');
    await page.waitForSelector('[data-layout=pro]');
    await page.click('[data-testid=left-audio]');
    await page.waitForSelector('[data-testid=pro-left] [data-testid=record]');
    await tapClip(page.locator('[data-testid=clip-video]').nth(1));
    if (!(await page.locator('[data-testid=pro-inspector]').isVisible())) await tapClip(page.locator('[data-testid=clip-video]').nth(1));
    await page.waitForSelector('[data-testid=pro-inspector] [data-testid=insp-clip-filter]');
    await page.click('[data-testid=insp-clip-filter]');
    await page.waitForSelector('[data-testid=pro-right] [data-testid=luts]');
    const w0 = (await page.locator('[data-testid=pro-left]').boundingBox()).width;
    const sb = await page.locator('[data-testid=split-left]').boundingBox();
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2); await page.mouse.down(); await page.mouse.move(sb.x + 80, sb.y + sb.height / 2, { steps: 6 }); await page.mouse.up();
    const w1 = (await page.locator('[data-testid=pro-left]').boundingBox()).width;
    await page.click('[data-testid=ws-audio]');
    const wsAudio = await page.locator('[data-testid=left-mixer]').getAttribute('class');
    await page.waitForSelector('[data-testid=pro-left] [data-testid=mixer]');
    await page.click('[data-testid=ws-farbe]');
    await page.waitForSelector('[data-testid=pro-left] [data-testid=scopes-panel]');
    await page.waitForSelector('[data-testid=pro-right] [data-testid=color-panel]');
    await sleep(600);
    const proLit = await page.locator('[data-testid=pro-left] [data-testid=scope-canvas]').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) n++; return n; });
    await page.screenshot({ path: out + 'tablet-pro-farbe.png' });
    proLit > 20 ? ok('Arbeitsbereich Farbe: Messanzeige links, Farbseite rechts') : fail('Arbeitsbereich Farbe ' + proLit);
    await page.click('[data-testid=ws-audio]');
    await page.screenshot({ path: out + 'tablet-pro.png' });
    w1 > w0 + 60 && /bg-accent/.test(wsAudio || '') ? ok(`Profi-Layout: Medien links, Inspektor rechts, Trennlinie verschiebbar (${Math.round(w0)} → ${Math.round(w1)} px), Arbeitsbereich Audio mit Mischpult`) : fail(`Profi-Layout ${w0}→${w1} ${wsAudio}`);
    await page.keyboard.press('Escape');
    await page.click('[data-testid=ws-schnitt]');
    await page.click('[data-testid=mode-simple]');
    await page.waitForSelector('[data-layout=tablet]');
    ok('Zurück zum Einfach-Modus');
  }

  for (const t of [0.5, 2.0, 4.6, 7.5]) {
    await page.evaluate(() => 0);
    await page.keyboard.press('Home');
    for (let i = 0; i < Math.round(t * 30); i++) await page.keyboard.press('ArrowRight');
    await sleep(300);
  }
  await page.screenshot({ path: out + `${DEVICE}-effects.png` });

  step('Format-Fabrik: Format ansehen (Vorschau), Projekt bleibt unverändert');
  {
    const pdF = await saved();
    await page.click('[data-testid=export]');
    await page.waitForSelector('[data-testid=format-factory]');
    const cnt = await page.locator('[data-testid^=ff-preview-]').count();
    await page.click('[data-testid="ff-preview-16:9"]');
    await page.waitForSelector('[data-testid=plan-bar]', { timeout: 90000 });
    const planTxt = await page.locator('[data-testid=plan-bar]').innerText();
    const cv = await page.locator('[data-testid=preview-canvas]').boundingBox();
    const pdP = await saved();
    /Format YouTube/.test(planTxt) && cv.width > cv.height && pdP.width === pdF.width ? ok(`Format-Fabrik: ${cnt} Formate, Vorschau YouTube 16:9 im Editor („${planTxt.split('\n')[0].slice(0, 80)}“), gespeichertes Projekt unverändert ${pdP.width}×${pdP.height}`) : fail(`Format-Fabrik Vorschau: ${planTxt.slice(0, 120)} · Leinwand ${Math.round(cv.width)}×${Math.round(cv.height)} · Projekt ${pdP.width}×${pdP.height}`);
    await page.click('[data-testid=plan-discard]');
    await sleep(400);
    const cv2 = await page.locator('[data-testid=preview-canvas]').boundingBox();
    const pdD = await saved();
    cv2.height > cv2.width && pdD.width === pdF.width && pdD.height === pdF.height ? ok('Verwerfen: wieder im Originalformat') : fail(`Verwerfen: ${Math.round(cv2.width)}×${Math.round(cv2.height)}`);
  }

  if (ONLY !== 'noexport') {
    step('Export');
    await page.click('[data-testid=export]');
    await page.waitForSelector('[data-testid=export-start]:not([disabled])');
    // Profile: passend zum 9:16-Projekt ist TikTok vorgewählt; YouTube (16:9) warnt und bietet Umstellen an
    const tiktokOn = /bg-accent/.test(await page.locator('[data-testid=profile-tiktok]').getAttribute('class'));
    await page.click('[data-testid=profile-youtube]');
    const warn = await page.locator('[data-testid=profile-mismatch]').isVisible();
    await page.click('[data-testid=profile-tiktok]');
    const warnGone = !(await page.locator('[data-testid=profile-mismatch]').isVisible());
    const lufsOn = await page.locator('[data-testid=profile-lufs]').isChecked();
    tiktokOn && warn && warnGone && lufsOn ? ok('Export-Profile: TikTok vorgewählt, YouTube warnt vor falschem Format, Lautheit −14 LUFS an') : fail(`Profile: TikTok ${tiktokOn}, Warnung ${warn}/${warnGone}, LUFS ${lufsOn}`);
    await page.click('[data-testid=export-advanced]');
    const fast = DEVICE === 'phone';
    if (fast) { await page.click('[data-testid=res-720]'); await page.click('[data-testid=fps-60]'); }
    const hevcOk = !(await page.locator('[data-testid=codec-hevc]').isDisabled());
    console.log('   HEVC auf diesem Gerät:', hevcOk ? 'ja' : 'nein (Knopf korrekt gesperrt)');
    await page.click('[data-testid=codec-h264]');
    await page.click('[data-testid=brmode-constant]');
    const estBytes = +(await page.locator('[data-testid=export-estimate]').getAttribute('data-bytes'));
    const t0 = Date.now();
    await page.click('[data-testid=export-start]');
    await page.waitForSelector('[data-testid=export-done]', { timeout: 1500000 });
    console.log('   Exportdauer', ((Date.now() - t0) / 1000).toFixed(1), 's');
    const b64 = await page.evaluate(async () => {
      const v = document.querySelector('[data-testid=export-done] video');
      const b = await (await fetch(v.src)).blob();
      const r = new FileReader();
      return new Promise((res) => { r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); });
    });
    writeFileSync(out + `${DEVICE}-export.mp4`, Buffer.from(b64, 'base64'));
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out + `${DEVICE}-export.mp4`]).toString());
    const vs = probe.streams.find((s) => s.codec_type === 'video');
    const as = probe.streams.find((s) => s.codec_type === 'audio');
    const wantH = fast ? 1280 : 1920, wantR = fast ? '60/1' : '30/1';
    vs?.codec_name === 'h264' && vs.height === wantH && vs.r_frame_rate === wantR ? ok(`Video h264 ${vs.width}x${vs.height} ${vs.r_frame_rate}`) : fail('Video-Stream ' + JSON.stringify(vs && { c: vs.codec_name, w: vs.width, h: vs.height, r: vs.r_frame_rate }));
    as?.codec_name === 'aac' ? ok(`Audio aac ${as.sample_rate} Hz`) : fail('Audio-Stream ' + as?.codec_name);
    // F5: geschätzte Größe vs. echte Größe, Bitraten-Modus im Ergebnis ehrlich benannt
    {
      const sizeTxt = await page.locator('[data-testid=export-size]').innerText();
      const real = Buffer.from(b64, 'base64').length, ratio = real / estBytes;
      ratio > 0.25 && ratio < 1.6 ? ok(`Größenschätzung bis ca. ${(estBytes / 1e6).toFixed(1)} MB, echt ${(real / 1e6).toFixed(1)} MB (×${ratio.toFixed(2)})`) : fail(`Größenschätzung ${estBytes} vs ${real}`);
      /CBR|konstant nicht unterstützt/.test(sizeTxt) ? ok('Konstante Bitrate gewählt: ' + (sizeTxt.match(/\(([^)]*(CBR|konstant)[^)]*)\)/)?.[1] ?? sizeTxt)) : fail('Bitraten-Modus fehlt im Ergebnis: ' + sizeTxt);
    }
    // Lautheit im fertigen Video (ffmpeg ebur128) – muss zur Angleichung im Mischpult passen
    const pdx = await saved();
    if (pdx.loudness) {
      let er = '';
      er = String(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', out + `${DEVICE}-export.mp4`, '-af', 'ebur128', '-f', 'null', '-']).stderr || '');
      const m = [...er.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
      const Ix = m ? parseFloat(m[1]) : NaN;
      Math.abs(Ix - pdx.loudness.measured) <= 1.5 ? ok(`Lautheit im Export: ${Ix} LUFS (Mischpult: ${pdx.loudness.measured})`) : fail(`Lautheit im Export ${Ix} statt ${pdx.loudness.measured}`);
    }
    // Direkt nach dem Export: Posting planen (Video wird übernommen)
    await page.click('[data-testid=export-plan]');
    await page.waitForSelector('[data-testid=post-editor]');
    const hasVid = await page.locator('[data-testid=post-editor] video').count();
    await page.click('[data-testid=post-save]');
    await page.waitForSelector('[data-testid=post-card]');
    const vp = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('seacut'); r.onsuccess = () => { const q = r.result.transaction('posts').objectStore('posts').getAll(); q.onsuccess = () => res(q.result[0]?.videoPath); }; }));
    hasVid && /^planner\//.test(vp || '') ? ok('Export → „Posting planen“: Video im Planer gespeichert') : fail(`Export → Planer: Video ${hasVid}, Pfad ${vp}`);
    await page.click('.fixed.inset-0 button[aria-label=Schließen]');
    // Format-Fabrik: ein zweites Format (1:1) als Kopie exportieren
    await page.click('[data-testid=export]');
    for (const id of ['tiktok', 'reels', 'shorts', '4:5', '1:1', '16:9']) { const c = page.locator(`[data-testid="ff-${id}"]`); if ((await c.isChecked()) !== (id === '1:1')) await c.click(); }
    await page.click('[data-testid=ff-run]');
    await page.waitForSelector('[data-testid=ff-result]', { timeout: 1500000 });
    const ffTxt = await page.locator('[data-testid=ff-result]').first().innerText();
    const ffB64 = await page.evaluate(async () => { const v = document.querySelector('[data-testid=ff-result] video'); const b = await (await fetch(v.src)).blob(); const r = new FileReader(); return new Promise((res) => { r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); }); });
    writeFileSync(out + `${DEVICE}-factory-1x1.mp4`, Buffer.from(ffB64, 'base64'));
    const ffv = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out + `${DEVICE}-factory-1x1.mp4`]).toString()).streams.find((x) => x.codec_type === 'video');
    const pdAfter = await saved();
    ffv && ffv.width === ffv.height && pdAfter.width !== pdAfter.height ? ok(`Format-Fabrik: 1:1-Kopie ${ffv.width}×${ffv.height} exportiert (${ffTxt.replace(/\s+/g, ' ').slice(0, 80)}), Projekt bleibt ${pdAfter.width}×${pdAfter.height}`) : fail('Format-Fabrik Export ' + JSON.stringify(ffv && { w: ffv.width, h: ffv.height }));
    await page.click('.fixed.inset-0 button[aria-label=Schließen]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=planner]'));
    // F5: ProRes (MOV) für einen kurzen Bereich (In 0 s / Out 1 s), geprüft mit ffprobe
    {
      await closePanel();
      await page.locator('[data-testid=tool-back]').isVisible().then((v) => v && page.locator('[data-testid=tool-back]').click());
      await page.keyboard.press('Home');
      await page.click('[data-testid=set-in]');
      for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('o');
      await page.click('[data-testid=export]');
      await page.waitForSelector('[data-testid=export-start]:not([disabled])');
      await page.click('[data-testid=export-advanced]');
      await page.click('[data-testid=res-720]'); await page.click('[data-testid=fps-24]');
      await page.click('[data-testid=codec-prores]'); await page.click('[data-testid=prores-0]');
      if (!(await page.locator('[data-testid=export-range]').isChecked())) await page.click('[data-testid=export-range]');
      const pt0 = Date.now();
      await page.click('[data-testid=export-start]');
      await page.waitForSelector('[data-testid=export-done]', { timeout: 900000 });
      const prB64 = await page.evaluate(async () => { const u = document.querySelector('[data-testid=export-done]').dataset.url; const b = await (await fetch(u)).blob(); const r = new FileReader(); return new Promise((res) => { r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); }); });
      writeFileSync(out + `${DEVICE}-prores.mov`, Buffer.from(prB64, 'base64'));
      const pp = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', out + `${DEVICE}-prores.mov`]).toString());
      const pv = pp.streams.find((x) => x.codec_type === 'video'), pa = pp.streams.find((x) => x.codec_type === 'audio');
      pv?.codec_name === 'prores' && pv.height === 1280 && Math.abs(+pv.nb_read_frames - 24) <= 1 && pa?.codec_name === 'pcm_s16le'
        ? ok(`ProRes-Export: ${pv.profile} ${pv.width}×${pv.height}, ${pv.nb_read_frames} Bilder, Ton ${pa.codec_name}, ${(Buffer.from(prB64, 'base64').length / 1e6).toFixed(1)} MB in ${((Date.now() - pt0) / 1000).toFixed(0)} s`)
        : fail('ProRes ' + JSON.stringify({ v: pv && { c: pv.codec_name, p: pv.profile, w: pv.width, h: pv.height, n: pv.nb_read_frames }, a: pa?.codec_name, f: pp.format?.format_name }));
      await page.click('.fixed.inset-0 button[aria-label=Schließen]');
      // Warteschlange: offenes Projekt in 720p/24 fps H.264
      await page.click('[data-testid=export]');
      await page.waitForSelector('[data-testid=export-start]:not([disabled])');
      await page.click('[data-testid=export-advanced]');
      await page.click('[data-testid=res-720]'); await page.click('[data-testid=fps-24]'); await page.click('[data-testid=codec-h264]');
      await page.click('[data-testid=export-queue] summary');
      const boxes = page.locator('[data-testid=export-queue] input[type=checkbox]');
      const nBox = await boxes.count();
      // das offene Projekt („(offen)“) auswählen
      const openRow = page.locator('[data-testid=export-queue] label', { hasText: '(offen)' });
      await openRow.locator('input').check();
      await page.click('[data-testid=eq-run]');
      await page.waitForSelector('[data-testid=eq-progress]', { timeout: 10000 });
      await page.waitForSelector('[data-testid=eq-result]', { timeout: 1500000 });
      await page.waitForSelector('[data-testid=eq-run]', { timeout: 60000 });
      const eqTxt = await page.locator('[data-testid=eq-result]').first().innerText();
      const eqB64 = await page.evaluate(async () => { const u = document.querySelector('[data-testid=eq-result]').dataset.url; if (!u) return ''; const b = await (await fetch(u)).blob(); const r = new FileReader(); return new Promise((res) => { r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); }); });
      let eqv = null;
      if (eqB64) { writeFileSync(out + `${DEVICE}-queue.mp4`, Buffer.from(eqB64, 'base64')); eqv = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out + `${DEVICE}-queue.mp4`]).toString()).streams.find((x) => x.codec_type === 'video'); }
      eqv?.codec_name === 'h264' && eqv.height === 1280 && eqv.r_frame_rate === '24/1' ? ok(`Warteschlange (${nBox} Projekte zur Auswahl): ${eqTxt.replace(/\s+/g, ' ').slice(0, 70)} → h264 ${eqv.width}×${eqv.height} 24 fps`) : fail('Warteschlange ' + eqTxt + ' ' + JSON.stringify(eqv && { c: eqv.codec_name, h: eqv.height, r: eqv.r_frame_rate }));
      // Protokoll: alle Exporte dieses Laufs
      await page.click('[data-testid=export-log] summary');
      const logN = await page.locator('[data-testid=export-log-entry]').count();
      const logTxt = await page.locator('[data-testid=export-log]').innerText();
      logN >= 4 && /PRORES/.test(logTxt) && /warteschlange/.test(logTxt) && /geschätzt/.test(logTxt) ? ok(`Protokoll: ${logN} Exporte (einzeln, Format-Fabrik, ProRes, Warteschlange) mit Größe und Schätzung`) : fail(`Protokoll ${logN}: ${logTxt.slice(0, 300)}`);
      await page.click('.fixed.inset-0 button[aria-label=Schließen]');
    }
  }

  step('Projektverwaltung');
  const modalClose = page.locator('.fixed.inset-0 button[aria-label=Schließen]');
  if (await modalClose.count()) await modalClose.first().click(); // Export-Fenster schließen
  await page.click('[data-testid=back]');
  await page.waitForSelector('[data-testid=all-projects]');
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Mein Test' : undefined));
  const menu = async () => { await page.locator('[data-testid=all-projects] [data-testid=project-menu]').first().click(); };
  await menu(); await page.click('[data-testid=pa-rename]');
  await page.waitForFunction(() => document.body.innerText.includes('Mein Test'));
  {
    // Beitrag im Posting-Planer eingeplant → Projekt steht auf „Geplant“ (C1)
    const st0 = await page.locator('[data-testid=all-projects] [data-testid=project-status]').first().innerText().catch(() => '');
    if (/Geplant/.test(st0)) ok('Eingeplanter Beitrag hat das Projekt auf „Geplant“ gesetzt'); else console.log('   (Beitrag ohne Projekt geplant – Status: ' + (st0 || 'keiner') + ')');
  }
  await menu(); await page.click('[data-testid=pa-status-kontrolle]');
  await page.waitForFunction(() => /Kontrolle/.test(document.querySelector('[data-testid=all-projects] [data-testid=project-status]')?.innerText || ''), null, { timeout: 5000 }).catch(() => {});
  const stTxt = await page.locator('[data-testid=all-projects] [data-testid=project-status]').first().innerText().catch(() => '');
  /Kontrolle/.test(stTxt) ? ok('Projekt-Status „Kontrolle“ gesetzt und angezeigt') : fail('Projekt-Status: ' + stTxt);
  let chkMsg = '';
  const onChk = (dlg) => { chkMsg = dlg.message(); dlg.dismiss(); };
  page.once('dialog', onChk);
  await menu(); await page.click('[data-testid=pa-check]');
  await page.waitForFunction(() => document.body.innerText.includes('Alle Medien vorhanden'), null, { timeout: 8000 }).catch(() => {});
  const allThere = await page.evaluate(() => document.body.innerText.includes('Alle Medien vorhanden'));
  page.off('dialog', onChk);
  allThere || /fehlen/.test(chkMsg) ? ok('Fehlende-Medien-Prüfung: ' + (allThere ? 'alle vorhanden' : chkMsg.split('\n')[0])) : fail('Medien-Prüfung ohne Ergebnis');
  if (await page.locator('[data-testid=project-actions]').count()) await page.keyboard.press('Escape');
  await menu(); await page.click('[data-testid=pa-duplicate]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=all-projects] [data-testid=project-card]').length === 2);
  ok('Umbenennen + Duplizieren');
  await page.locator('[data-testid=all-projects] [data-testid=project-menu]').last().click(); await page.click('[data-testid=pa-versions]');
  await page.waitForSelector('[data-testid=versions] .panel');
  ok('Sicherungsstände vorhanden');
  await closeModal();
  const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await menu(); await page.click('[data-testid=pa-export]'); })()]);
  const pkg = out + 'test.seacut';
  await dl.saveAs(pkg);
  await page.setInputFiles('[data-testid=import-input]', pkg);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=all-projects] [data-testid=project-card]').length === 3, null, { timeout: 30000 });
  ok('Projektpaket exportiert + importiert');
  await menu(); await page.click('[data-testid=pa-archive]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=all-projects] [data-testid=project-card]').length === 2);
  await page.click('[data-testid=tab-archive]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=all-projects] [data-testid=project-card]').length === 1);
  ok('Archivieren');
  await menu(); await page.click('[data-testid=pa-delete]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=all-projects]'));
  ok('Löschen');
  await page.screenshot({ path: out + `${DEVICE}-home.png` });

  step('Creator-Workspace (C1)');
  {
    const wsErr = pageErrors.length;
    const iso = (dd) => { const d = new Date(); d.setDate(d.getDate() + dd); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    await page.click('[data-testid=home-workspace]');
    await page.waitForSelector('[data-testid=workspace]');
    // Projekte nach Arbeitsschritt: ein Projekt auf „Schnitt“ schieben
    const nPipe = await page.locator('[data-testid=ws-pipe-item]').count();
    await page.locator('[data-testid=ws-pipe-kontrolle] [data-testid=ws-pipe-select]').first().selectOption('schnitt');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=ws-pipe-schnitt] [data-testid=ws-pipe-item]').length === 1, null, { timeout: 5000 }).then(() => ok(`Projekt-Pipeline (8 Schritte, ${nPipe} Projekte): „Kontrolle“ → „Schnitt“`)).catch(() => fail('Pipeline'));
    // Ideen
    await page.click('[data-testid=ws-tab-ideen]');
    await page.fill('[data-testid=ws-idea-title]', 'Kabinen-Tour Deck 9');
    await page.fill('[data-testid=ws-idea-notes]', 'Hook: 3 Dinge, die keiner weiß');
    await page.fill('[data-testid=ws-idea-tags]', 'kreuzfahrt, tour');
    await page.click('[data-testid=ws-idea-add]');
    await page.fill('[data-testid=ws-idea-title]', 'Buffet-Ranking');
    await page.click('[data-testid=ws-idea-add]');
    await page.fill('[data-testid=ws-idea-search]', 'keiner weiß');
    const nIdea = await page.locator('[data-testid=ws-idea]').count();
    await page.fill('[data-testid=ws-idea-search]', '');
    await page.locator('[data-testid=ws-idea]', { hasText: 'Kabinen-Tour' }).locator('[data-testid=ws-idea-project]').click();
    await page.waitForSelector('[data-testid=ws-idea] >> text=Projekt angelegt');
    await page.click('[data-testid=ws-tab-pipeline]');
    const inIdee = await page.locator('[data-testid=ws-pipe-idee]').innerText();
    nIdea === 1 && /Kabinen-Tour/.test(inIdee) ? ok('Ideen: speichern, in Notizen suchen, als Projekt (Status „Idee“) anlegen') : fail('Ideen ' + JSON.stringify({ nIdea, inIdee }));
    // Aufgaben
    await page.click('[data-testid=ws-tab-aufgaben]');
    await page.fill('[data-testid=ws-task-title]', 'Voice-over aufnehmen');
    await page.fill('[data-testid=ws-task-due]', iso(1));
    await page.locator('[data-testid=ws-task-project]').selectOption({ label: 'Kabinen-Tour Deck 9' });
    await page.click('[data-testid=ws-task-add]');
    await page.fill('[data-testid=ws-task-title]', 'Thumbnail bauen');
    await page.click('[data-testid=ws-task-add]');
    await page.locator('[data-testid=ws-task]', { hasText: 'Thumbnail' }).locator('[data-testid=ws-task-done]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=ws-task]').length === 1);
    const tTxt = await page.locator('[data-testid=ws-task]').innerText();
    /morgen/.test(tTxt) && /Kabinen-Tour/.test(tTxt) ? ok('Aufgaben: Frist „morgen“, Projekt verknüpft, Erledigtes ausgeblendet') : fail('Aufgaben ' + tTxt);
    // Einnahmenbuch
    await page.click('[data-testid=ws-tab-geld]');
    await page.fill('[data-testid=ws-m-amount]', '250,50');
    await page.fill('[data-testid=ws-m-partner]', 'Reiseblog Y');
    await page.fill('[data-testid=ws-m-note]', 'Bildlizenz');
    await page.click('[data-testid=ws-m-status-bestaetigt]');
    await page.fill('[data-testid=ws-m-due]', iso(-2));
    await page.click('[data-testid=ws-m-add]');
    const cents = async (k) => +(await page.locator(`[data-testid=ws-sum-${k}]`).getAttribute('data-cents'));
    await page.waitForFunction(() => document.querySelector('[data-testid=ws-sum-bestaetigt]')?.dataset.cents === '25050');
    (await cents('ueberfaellig')) === 25050 ? ok('Einnahme 250,50 € „Bestätigt“ mit Zahlungsziel vor 2 Tagen → „Überfällig“') : fail('Überfällig ' + (await cents('ueberfaellig')));
    const y = new Date().getFullYear();
    const csv = `Buchungstag;Beguenstigter/Zahlungspflichtiger;Verwendungszweck;Betrag (EUR)\n01.02.${y};Reederei Nord;Reel Februar;1.200,00\n02.02.${y};Supermarkt;Einkauf;-45,10\nkaputt;X;Y;10\n05.02.${y};TikTok;Creator Rewards;38,17\n`;
    await page.setInputFiles('[data-testid=ws-csv-input]', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForSelector('[data-testid=ws-csv-report]');
    const rep1 = await page.locator('[data-testid=ws-csv-report]').innerText();
    await page.setInputFiles('[data-testid=ws-csv-input]', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => /doppelt/.test(document.querySelector('[data-testid=ws-csv-report]')?.innerText || ''));
    const rep2 = await page.locator('[data-testid=ws-csv-report]').innerText();
    /^2 importiert/.test(rep1) && /Zeile 3: Ausgabe/.test(rep1) && /Zeile 4: ungültiges Datum/.test(rep1) && /^0 importiert, 2 doppelt/.test(rep2) && (await cents('erhalten')) === 123817
      ? ok('CSV-Import (Bank-Export): 2 Einnahmen übernommen, Ausgabe + kaputte Zeile gemeldet, zweiter Import erkennt Doppelte') : fail('CSV ' + JSON.stringify({ rep1, rep2, e: await cents('erhalten') }));
    await page.locator('[data-testid=ws-money]', { hasText: 'Reiseblog' }).locator('[data-testid=ws-money-status]').selectOption('erhalten');
    await page.waitForFunction(() => document.querySelector('[data-testid=ws-sum-erhalten]')?.dataset.cents === '148867');
    (await cents('ueberfaellig')) === 0 ? ok('Auf „Erhalten“ gesetzt: Summen aktualisiert, nichts mehr überfällig') : fail('Status-Wechsel');
    const [cdl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('[data-testid=ws-csv-export]')]);
    const csvOut = readFileSync(await cdl.path(), 'utf8');
    /Reederei Nord;Reel Februar;1200,00;Erhalten/.test(csvOut) && csvOut.trim().split('\n').length === 4 ? ok(`CSV-Export für Excel/Numbers (${cdl.suggestedFilename()})`) : fail('CSV-Export ' + csvOut.slice(0, 200));
    // Kooperation → Honorar ins Einnahmenbuch → Fristen
    await page.click('[data-testid=ws-tab-koop]');
    await page.fill('[data-testid=ws-c-partner]', 'Sonnencreme Z');
    await page.fill('[data-testid=ws-c-deliv]', '1 Reel + 2 Storys');
    await page.fill('[data-testid=ws-c-fee]', '800');
    await page.fill('[data-testid=ws-c-deadline]', iso(5));
    await page.click('[data-testid=ws-c-add]');
    await page.locator('[data-testid=ws-coop-status]').selectOption('zugesagt');
    await page.click('[data-testid=ws-coop-pay]');
    await page.waitForFunction(() => /von 800,00/.test(document.querySelector('[data-testid=ws-coop-paid]')?.innerText || ''));
    ok('Kooperation (zugesagt, 800 €) mit Honorar als „Bestätigt“ im Einnahmenbuch');
    await page.click('[data-testid=ws-tab-fristen]');
    const dls = await page.locator('[data-testid=ws-deadline]').evaluateAll((els) => els.map((e) => [+e.dataset.days, e.innerText.replace(/\s+/g, ' ')]));
    dls.length === 3 && dls[0][0] === 1 && /Voice-over/.test(dls[0][1]) && dls[1][0] === 5 && /Sonnencreme/.test(dls[1][1]) && dls[2][0] === 35 ? ok('Fristen: Aufgabe (morgen), Abgabe (in 5 Tagen), Zahlungsziel (in 35 Tagen) sortiert') : fail('Fristen ' + JSON.stringify(dls));
    await page.screenshot({ path: out + `${DEVICE}-workspace.png` });
    // C2: Statistik per Import (CSV + Excel), Dashboard, Auswertung
    {
      await page.click('[data-testid=ws-tab-statistik]');
      await page.waitForSelector('[data-testid=stat-howto]');
      const day0 = new Date(); day0.setHours(0, 0, 0, 0);
      const dAt = (back) => new Date(day0.getTime() - back * 86400000);
      const EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      // TikTok-ähnlich: 42 Tage, Datum ohne Jahr, Summenzeile am Ende
      let tk = 'Date,Video Views,Profile Views,Likes,Comments,Shares\n';
      let sum28 = 0, sumPrev = 0;
      for (let i = 41; i >= 0; i--) { const v = 1000 + (41 - i) * 20; if (i < 28) sum28 += v; else if (i < 56) sumPrev += v; tk += `${EN[dAt(i).getMonth()]} ${dAt(i).getDate()},${v},${Math.round(v / 25)},${Math.round(v / 12)},${Math.round(v / 200)},${Math.round(v / 300)}\n`; }
      tk += 'Total,0,0,0,0,0\n';
      await page.setInputFiles('[data-testid=stat-input]', { name: 'tiktok_overview.csv', mimeType: 'text/csv', buffer: Buffer.from(tk) });
      await page.waitForSelector('[data-testid=stat-map]');
      const sum1 = await page.locator('[data-testid=stat-map-summary]').innerText();
      const plOn = await page.locator('[data-testid=stat-map-pl-tiktok]').getAttribute('class');
      /42 Tage erkannt, 1 Zeilen übersprungen/.test(sum1) && /opt-on/.test(plOn) ? ok('TikTok-Export erkannt: 42 Tage (Datum ohne Jahr), Summenzeile übersprungen') : fail('Zuordnung ' + sum1);
      await page.click('[data-testid=stat-map-go]');
      await page.waitForSelector('[data-testid=stat-total-tiktok]');
      const tv = await page.locator('[data-testid=stat-total-tiktok]').getAttribute('data-value');
      const tch = +(await page.locator('[data-testid=stat-total-tiktok]').getAttribute('data-change'));
      +tv === sum28 && Math.abs(tch - ((sum28 / 28) / (sumPrev / 14) - 1)) < 1e-6 ? ok(`Aufrufe 28 Tage: ${(+tv).toLocaleString('de-DE')} (▲ ${Math.round(tch * 100)} % Ø pro Tag ggü. davor – dort nur 14 Tage Daten, daher Tagesschnitt statt Summe)`) : fail('Summe ' + JSON.stringify({ tv, sum28, tch }));
      // YouTube als Excel-Datei (mit Vorspann-Zeile)
      const { zipSync, strToU8 } = await import('fflate');
      const cells = [['Kanal-Export'], ['Datum', 'Aufrufe', 'Wiedergabezeit (Stunden)', 'Abonnenten']];
      for (let i = 27; i >= 0; i--) cells.push([`${dAt(i).getFullYear()}-${String(dAt(i).getMonth() + 1).padStart(2, '0')}-${String(dAt(i).getDate()).padStart(2, '0')}`, String(300 + i), (i / 10).toFixed(1), String(i % 3)]);
      const colL = (j) => String.fromCharCode(65 + j);
      const sheet = '<worksheet><sheetData>' + cells.map((r, i) => `<row r="${i + 1}">` + r.map((c, j) => isNaN(+c) || c.includes('-') ? `<c r="${colL(j)}${i + 1}" t="inlineStr"><is><t>${c}</t></is></c>` : `<c r="${colL(j)}${i + 1}"><v>${c}</v></c>`).join('') + '</row>').join('') + '</sheetData></worksheet>';
      const xlsx = zipSync({ 'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Diagrammdaten" sheetId="1" r:id="rId1"/></sheets></workbook>'), 'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'), 'xl/worksheets/sheet1.xml': strToU8(sheet) });
      await page.setInputFiles('[data-testid=stat-input]', { name: 'YouTube Analytics.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(xlsx) });
      await page.waitForSelector('[data-testid=stat-map]');
      const sum2 = await page.locator('[data-testid=stat-map-summary]').innerText();
      await page.click('[data-testid=stat-map-go]');
      await page.waitForSelector('[data-testid=stat-total-youtube]');
      const yv = +(await page.locator('[data-testid=stat-total-youtube]').getAttribute('data-value'));
      /28 Tage erkannt/.test(sum2) && yv === Array.from({ length: 28 }, (_, i) => 300 + i).reduce((a, b) => a + b, 0) ? ok(`YouTube-Excel-Datei (XLSX) importiert: ${sum2}, ${yv} Aufrufe`) : fail('XLSX ' + JSON.stringify({ sum2, yv }));
      // Instagram-Beiträge
      let ig = 'Permalink;Beschreibung;Veröffentlichungszeit;Aufrufe;Likes;Kommentare;Geteilt;Gespeichert\n';
      [['Kabinen-Tour', 9000], ['Buffet', 1200], ['Sonnenuntergang', 1500], ['Hafen', 1100], ['Pool', 1300], ['Show', 1000]].forEach(([t, v], k) => { const d = dAt(k * 3); ig += `https://instagram.com/p/x${k};${t};${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} 18:00;${v};${Math.round(v / 10)};${k};${k * 2};${k}\n`; });
      await page.setInputFiles('[data-testid=stat-input]', { name: 'instagram_beitraege.csv', mimeType: 'text/csv', buffer: Buffer.from(ig) });
      await page.waitForSelector('[data-testid=stat-map]');
      const kindPost = await page.locator('[data-testid=stat-map-kind-post]').getAttribute('class');
      await page.click('[data-testid=stat-map-go]');
      await page.waitForSelector('[data-testid=stat-post]');
      const firstPost = await page.locator('[data-testid=stat-post]').first().innerText();
      /opt-on/.test(kindPost) && /Kabinen-Tour/.test(firstPost) && (await page.locator('[data-testid=stat-post]').count()) === 6 ? ok('Instagram-Beiträge importiert, Top-Beitrag oben') : fail('Beiträge ' + firstPost);
      // Diagramm: drei Linien, Tooltip beim Berühren, Tabellenansicht
      const lines = await page.locator('[data-testid^=stat-line-]').count();
      const svgL = page.locator('[data-testid=stat-chart] svg');
      await svgL.scrollIntoViewIfNeeded();
      const cb = await svgL.boundingBox();
      await page.mouse.move(cb.x + cb.width * 0.6, cb.y + cb.height / 2);
      if (!(await page.locator('[data-testid=stat-tooltip]').count())) await svgL.tap({ position: { x: cb.width * 0.6, y: cb.height / 2 } }).catch(() => {}); // Touch (Handy)
      const tip = await page.locator('[data-testid=stat-tooltip]').innerText().catch(() => '');
      lines === 2 && /TikTok/.test(tip) && /YouTube/.test(tip) ? ok(`Diagramm: ${lines} Linien (Beiträge haben keine Tageswerte), Tooltip: ${tip.replace(/\s+/g, ' ')}`) : fail('Diagramm ' + JSON.stringify({ lines, tip }));
      await page.click('[data-testid=stat-table-toggle]');
      const trs = await page.locator('[data-testid=stat-daytable] tbody tr').count();
      trs === 28 ? ok('Tabellenansicht: 28 Tage') : fail('Tabelle ' + trs);
      await page.click('[data-testid=stat-table-toggle]');
      const ins = await page.locator('[data-testid=stat-insight]').evaluateAll((els) => els.map((e) => e.dataset.id + ':' + e.innerText.replace(/\s+/g, ' ')));
      ins.some((x) => /^trend:.*steigend/.test(x)) && ins.some((x) => /^top:.*Kabinen-Tour/.test(x)) && ins.some((x) => /^eng:/.test(x)) ? ok(`Auswertung: ${ins.length} Hinweise (Trend steigend, Top-Beitrag, Interaktionsrate), jeweils mit Datengrundlage`) : fail('Auswertung ' + JSON.stringify(ins));
      await page.locator('[data-testid=stat-metric]').selectOption('likes');
      const lv = +(await page.locator('[data-testid=stat-total-tiktok]').getAttribute('data-value'));
      lv > 0 && lv < sum28 ? ok('Kennzahl gewechselt: Likes') : fail('Likes ' + lv);
      await page.screenshot({ path: out + `${DEVICE}-statistik.png` });
      // Import löschen → YouTube-Zahlen weg
      await page.click('[data-testid=stat-imports] summary');
      await page.locator('[data-testid=stat-import-row]', { hasText: 'YouTube' }).locator('[data-testid=stat-import-del]').click();
      await page.waitForFunction(() => !document.querySelector('[data-testid=stat-total-youtube]'));
      ok('Import gelöscht: YouTube-Zahlen entfernt');
    }
    await page.click('[data-testid=ws-close]');
    const tileTxt = await page.locator('[data-testid=home-workspace]').innerText();
    /1 Fristen/.test(tileTxt) ? ok('Startseite zeigt anstehende Fristen am Workspace-Symbol') : fail('Kachel ' + tileTxt);
    pageErrors.length === wsErr ? ok('Workspace ohne Fehler') : fail('Fehler: ' + pageErrors.slice(wsErr).join(' | '));
  }

  await page.click('[data-testid=storage-persist]');
  await page.waitForSelector('[data-testid=storage-help]', { timeout: 5000 }).then(() => ok('Speicher-Hilfe: „Mehr Platz für Medien“ erklärt')).catch(() => fail('Speicher-Hilfe fehlt'));
  await page.locator('.fixed.inset-0 button[aria-label=Schließen]').first().click().catch(() => {});
  external.length ? fail('Externe Anfragen: ' + external.join(', ')) : ok('Keine einzige externe Netzwerkanfrage');
} catch (e) {
  console.error(e);
  failed = true;
  await page.screenshot({ path: out + 'error.png' }).catch(() => {});
} finally {
  await ctx.close();
  rmSync(profileDir, { recursive: true, force: true });
  server?.kill();
}
console.log(failed ? '\nFEHLGESCHLAGEN' : '\nALLE TESTS OK');
process.exit(failed ? 1 : 0);
