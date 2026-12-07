// Backup & Wiederherstellung: Projekte + Mediathek-Metadaten (+ optional eigene Medien) als ZIP
import { Zip, ZipPassThrough, Unzip, UnzipInflate } from 'fflate';
import { db } from '../db/db';
import { readFile, openFileWriter, hasOpfs } from '../storage/files';
import { saveAssets } from './assetStore';
import type { Asset } from '../types';

const OWN = new Set(['user', 'voice']);

export async function createBackup(includeOwnMedia: boolean, onProgress?: (s: string) => void): Promise<Blob> {
  const [projects, assets, packs, work, stats, statImports] = await Promise.all([db.projects.toArray(), db.assets.toArray(), db.packs.toArray(), db.work.toArray(), db.stats.toArray(), db.statImports.toArray()]);
  const own = assets.filter((a) => OWN.has(a.category));
  const ownPeaks = await db.peaks.bulkGet(own.map((a) => a.id));
  const json = {
    format: 'seacut-backup', version: 1, createdAt: new Date().toISOString(),
    projects, assets, packs, work, stats, statImports,
    peaks: ownPeaks.filter(Boolean),
    note: 'Mediendateien aus Paketen/Downloads sind nicht enthalten – bei Bedarf ZIP-Pakete erneut importieren.',
  };
  const parts: BlobPart[] = [];
  const zip = new Zip((err, chunk) => { if (err) throw err; parts.push(chunk.slice()); });
  const addBytes = (name: string, data: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(data, true); };
  addBytes('backup.json', new TextEncoder().encode(JSON.stringify(json)));
  if (includeOwnMedia) {
    let i = 0;
    for (const a of own) {
      onProgress?.(`Eigene Medien ${++i}/${own.length}`);
      for (const p of [a.path, a.thumbPath].filter(Boolean) as string[]) {
        try { addBytes(p, new Uint8Array(await (await readFile(p)).arrayBuffer())); } catch { /* fehlt */ }
      }
    }
  }
  zip.end();
  return new Blob(parts, { type: 'application/zip' });
}

export interface RestoreResult { projects: number; assets: number; files: number }

export async function restoreBackup(file: File, onProgress?: (s: string) => void): Promise<RestoreResult> {
  let jsonText = '';
  let files = 0;
  if (/\.json$/i.test(file.name)) jsonText = await file.text();
  else {
    if (!(await hasOpfs())) throw new Error('Kein OPFS verfügbar');
    const dec = new TextDecoder();
    const pending: Promise<void>[] = [];
    let chain = Promise.resolve();
    const uz = new Unzip();
    uz.register(UnzipInflate);
    uz.onfile = (f) => {
      if (f.name === 'backup.json') { f.ondata = (e, d, fin) => { if (e) throw e; jsonText += dec.decode(d, { stream: !fin }); }; f.start(); return; }
      if (!/^(media|thumbs)\//.test(f.name)) return;
      const wp = openFileWriter(f.name);
      f.ondata = (e, d, fin) => {
        if (e) throw e;
        const copy = d.slice();
        chain = chain.then(async () => { const w = await wp; await w.write(copy); if (fin) { await w.close(); files++; } });
      };
      f.start();
    };
    const reader = (file.stream() as ReadableStream<Uint8Array>).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { uz.push(new Uint8Array(0), true); break; }
      for (let o = 0; o < value.length; o += 65536) uz.push(value.subarray(o, o + 65536));
      await chain;
      onProgress?.(`Entpacke … ${files} Dateien`);
    }
    await chain;
    await Promise.all(pending);
  }
  const j = JSON.parse(jsonText || '{}');
  if (j.format !== 'seacut-backup') throw new Error('Keine easyCut-Sicherung');
  const peaks = new Map<string, number[]>((j.peaks || []).map((p: any) => [p.id, p.peaks]));
  const assets: Asset[] = (j.assets || []).map((a: Asset) => ({ ...a, peaks: peaks.get(a.id) }));
  await saveAssets(assets);
  if (j.packs?.length) await db.packs.bulkPut(j.packs);
  // Statistik: Importe ergänzen (gleiche Tage/Beiträge werden vom neueren Stand überschrieben)
  if (Array.isArray(j.statImports)) await db.statImports.bulkPut(j.statImports.filter((x: any) => x && typeof x.id === 'string'));
  if (Array.isArray(j.stats)) await db.stats.bulkPut(j.stats.filter((x: any) => x && typeof x.id === 'string' && x.metrics && typeof x.metrics === 'object'));
  // Workspace (Ideen, Aufgaben, Einnahmen, Kooperationen): fehlende ergänzen, vorhandene nicht überschreiben
  if (Array.isArray(j.work) && j.work.length) {
    const have = new Set(await db.work.toCollection().primaryKeys());
    await db.work.bulkPut(j.work.filter((w: any) => w && typeof w.id === 'string' && ['idea', 'task', 'money', 'coop'].includes(w.kind) && !have.has(w.id)));
  }
  // Projekte nur ergänzen/aktualisieren, wenn die Sicherung neuer ist
  let projects = 0;
  for (const p of j.projects || []) {
    const ex = await db.projects.get(p.id);
    if (!ex || ex.updatedAt <= p.updatedAt) { await db.projects.put(p); projects++; }
  }
  return { projects, assets: assets.length, files };
}

/** Prüft, ob Mediendateien fehlen (z. B. nachdem iOS Speicher freigegeben hat) */
export async function checkMissing(onProgress?: (done: number, total: number) => void): Promise<{ missing: Asset[]; total: number }> {
  const all = await db.assets.toArray();
  const missing: Asset[] = [];
  let i = 0;
  for (const a of all) {
    try { await readFile(a.path); } catch { missing.push(a); }
    if (++i % 200 === 0) onProgress?.(i, all.length);
  }
  return { missing, total: all.length };
}
