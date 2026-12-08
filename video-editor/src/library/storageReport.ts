// Speicher-Übersicht: wofür wird wie viel Platz belegt? (+ Aufräum-Funktionen)
import { db } from '../db/db';
import { hasOpfs, deleteFile } from '../storage/files';
import { CACHE_NAME as MODEL_CACHE } from '../subtitles/model';

export interface StorageArea { id: string; label: string; bytes: number; count?: number; hint: string; unit?: string }

const CAT_LABEL: Record<string, string> = {
  video: 'Videos (B-Roll)', music: 'Musik', sfx: 'Soundeffekte', image: 'Bilder', overlay: 'Overlays & Sticker', voice: 'Eigene Aufnahmen', user: 'Eigene Fotos & Videos', transition: 'Übergangs-Masken (erzeugt)',
};

/** Summe aller Dateigrößen in einem OPFS-Ordner (rekursiv) */
async function dirSize(dir: FileSystemDirectoryHandle): Promise<{ bytes: number; count: number }> {
  let bytes = 0, count = 0;
  for await (const [, h] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'file') { bytes += (await (h as FileSystemFileHandle).getFile()).size; count++; }
    else { const r = await dirSize(h as FileSystemDirectoryHandle); bytes += r.bytes; count += r.count; }
  }
  return { bytes, count };
}
async function opfsDir(name: string) {
  try { const root = await navigator.storage.getDirectory(); return await dirSize(await root.getDirectoryHandle(name)); } catch { return { bytes: 0, count: 0 }; }
}
async function cacheSize(match: (name: string) => boolean): Promise<{ bytes: number; count: number }> {
  let bytes = 0, count = 0;
  if (!('caches' in window)) return { bytes, count };
  for (const name of await caches.keys()) {
    if (!match(name)) continue;
    const c = await caches.open(name);
    for (const req of await c.keys()) {
      const r = await c.match(req);
      const len = Number(r?.headers.get('content-length'));
      bytes += Number.isFinite(len) && len > 0 ? len : (await r?.blob())?.size ?? 0;
      count++;
    }
  }
  return { bytes, count };
}

export async function storageReport(): Promise<{ areas: StorageArea[]; total: number; quota: number; usage: number }> {
  const areas: StorageArea[] = [];
  // Mediathek je Kategorie (aus den Einträgen der Datenbank)
  const byCat = new Map<string, { bytes: number; count: number }>();
  await db.assets.each((a) => { const e = byCat.get(a.category) ?? { bytes: 0, count: 0 }; e.bytes += a.size ?? 0; e.count++; byCat.set(a.category, e); });
  for (const [cat, e] of [...byCat].sort((a, b) => b[1].bytes - a[1].bytes)) {
    areas.push({ id: 'media-' + cat, label: CAT_LABEL[cat] ?? cat, bytes: e.bytes, count: e.count, hint: 'Mediathek → Verwalten (Pakete entfernen)' });
  }
  if (await hasOpfs()) {
    const ex = await opfsDir('exports');
    areas.push({ id: 'exports', label: 'Exportierte Videos (Kopien)', bytes: ex.bytes, count: ex.count, hint: 'Sicherheitskopien deiner Exporte – kann gelöscht werden' });
    const th = await opfsDir('thumbs');
    areas.push({ id: 'thumbs', label: 'Vorschaubilder', bytes: th.bytes, count: th.count, hint: 'Werden automatisch erstellt' });
    const fo = await opfsDir('fonts'), lu = await opfsDir('luts');
    areas.push({ id: 'fonts', label: 'Eigene Schriften & Looks (LUTs)', bytes: fo.bytes + lu.bytes, count: fo.count + lu.count, hint: 'Text & Schriften / Filter → Looks' });
  }
  // Projekte + Sicherungsstände (JSON-Größe als Näherung)
  let pBytes = 0, pCount = 0, vBytes = 0, vCount = 0;
  await db.projects.each((p) => { pBytes += JSON.stringify(p).length; pCount++; });
  await db.versions.each((v) => { vBytes += JSON.stringify(v).length; vCount++; });
  areas.push({ id: 'projects', label: 'Projekte', bytes: pBytes, count: pCount, unit: 'Projekte', hint: 'Startseite → ⋯ → Löschen/Archivieren' });
  areas.push({ id: 'versions', label: 'Sicherungsstände', bytes: vBytes, count: vCount, unit: 'Stände', hint: 'Ältere können gelöscht werden' });
  const model = await cacheSize((n) => n === MODEL_CACHE);
  const big = (await hasOpfs()) ? await opfsDir('models') : { bytes: 0, count: 0 };
  // Ausweichspeicher (App-Datenbank) für Geräte, auf denen der Datei-Speicher nicht schreibt
  let idbB = 0, idbN = 0;
  await db.blobs.where('path').startsWith('models/').each((r) => { if (!r.path.endsWith('.ok')) { idbB += r.blob.size; idbN++; } });
  areas.push({ id: 'models', label: 'KI-Modelle (Untertitel, Bild-KI, Sprach-KI)', bytes: model.bytes + big.bytes + idbB, count: model.count + big.count + idbN, hint: 'Download-Center → jeweils „Löschen“' });
  const app = await cacheSize((n) => n.includes('workbox') || n.includes('precache'));
  areas.push({ id: 'app', label: 'App (Offline-Kopie inkl. Freistell-KI & Export)', bytes: app.bytes, count: app.count, hint: 'Wird für den Offline-Betrieb gebraucht' });
  let quota = 0, usage = 0;
  try { const e = await navigator.storage.estimate(); quota = e.quota ?? 0; usage = e.usage ?? 0; } catch { /* egal */ }
  const total = areas.reduce((s, a) => s + a.bytes, 0);
  return { areas, total, quota, usage };
}

/** Alle Export-Kopien löschen; liefert freigegebene Bytes */
export async function clearExports(): Promise<number> {
  if (!(await hasOpfs())) return 0;
  const root = await navigator.storage.getDirectory();
  let dir: FileSystemDirectoryHandle;
  try { dir = await root.getDirectoryHandle('exports'); } catch { return 0; }
  const { bytes } = await dirSize(dir);
  const names: string[] = [];
  for await (const [n] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) names.push(n);
  for (const n of names) await deleteFile(`exports/${n}`).catch(() => dir.removeEntry(n, { recursive: true }));
  return bytes;
}

/** Nur die neuesten `keep` Sicherungsstände je Projekt behalten; liefert Anzahl gelöschter */
export async function pruneVersions(keep = 3): Promise<number> {
  const all = await db.versions.toArray();
  const byP = new Map<string, typeof all>();
  for (const v of all) { const l = byP.get(v.projectId) ?? []; l.push(v); byP.set(v.projectId, l); }
  const del: number[] = [];
  for (const l of byP.values()) l.sort((a, b) => b.at - a.at).slice(keep).forEach((v) => del.push(v.id!));
  await db.versions.bulkDelete(del);
  return del.length;
}
