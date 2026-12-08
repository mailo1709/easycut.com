// KI-Modelldateien im Datei-Speicher der App (OPFS) statt im Browser-Cache.
// Grund: Safari bricht beim Speichern großer Dateien (≥ ~100 MB) im Cache-Speicher mit „Internal error“ ab.
// OPFS schreibt stückweise auf die Platte (wie bei den Mediendateien) – auch 1,2 GB ohne Arbeitsspeicher-Spitze.
// Läuft im Hauptthread und in Workern. Ältere Installationen im Cache werden weiter gefunden.

export const modelPath = (url: string) => 'models/' + url.replace(/^https?:\/\/[^/]+\//, '').replace(/[^\w.\-/]/g, '_');

async function opfsFile(path: string): Promise<File | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    let dir = await navigator.storage.getDirectory();
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop()!;
    for (const p of parts) dir = await dir.getDirectoryHandle(p);
    return await (await dir.getFileHandle(name)).getFile();
  } catch { return null; }
}

/** Gespeicherte Modelldatei als Response (OPFS, sonst alter Browser-Cache), oder undefined */
const okMark = (url: string) => modelPath(url) + '.ok';
/** Nur vollständig geladene Dateien zählen (Markierung wird erst nach dem letzten Stück geschrieben) */
async function completeFile(url: string): Promise<Blob | null> {
  const f = await opfsFile(modelPath(url));
  if (f && f.size > 0 && (await opfsFile(okMark(url)))) return f;
  return idbFile(url);
}

// ── Ausweichspeicher: App-Datenbank (IndexedDB) in 32-MB-Teilen ──
// Für Geräte, auf denen der Datei-Speicher (OPFS) nicht schreibt oder hängt. Safari legt Blobs dort als Dateien ab.
const PART = 32 * 1024 * 1024;
const partKey = (p: string, i: number) => `${p}#${i}`;
const idb = async () => (await import('../db/db')).db;
async function idbFile(url: string): Promise<Blob | null> {
  try {
    const db = await idb();
    if (!(await db.blobs.get(okMark(url)))) return null;
    const p = modelPath(url);
    const parts: Blob[] = [];
    for (let i = 0; ; i++) { const r = await db.blobs.get(partKey(p, i)); if (!r) break; parts.push(r.blob); }
    const b = new Blob(parts);
    return b.size > 0 ? b : null;
  } catch { return null; }
}
async function idbClear(path: string) {
  const db = await idb();
  await db.blobs.where('path').startsWith(path + '#').delete();
}
async function idbWriter(path: string) {
  const db = await idb();
  await idbClear(path);
  let buf: Uint8Array[] = [], size = 0, i = 0;
  const flush = async () => { if (!size) return; await db.blobs.put({ path: partKey(path, i++), blob: new Blob(buf as BlobPart[]) }); buf = []; size = 0; };
  return {
    write: async (c: Uint8Array) => { buf.push(c); size += c.length; if (size >= PART) await flush(); },
    close: flush,
    abort: async () => { buf = []; await idbClear(path).catch(() => {}); },
  };
}

/** Schreibt der Datei-Speicher auf diesem Gerät wirklich? Kurzer Probelauf mit Zeitlimit, einmal pro Sitzung. */
let opfsWrites: Promise<boolean> | null = null;
export function opfsWritable(): Promise<boolean> {
  return (opfsWrites ??= (async () => {
    try {
      const { openFileWriter, deleteFile } = await import('../storage/files');
      const w = await openFileWriter('models/.probe', { timeoutMs: 8000 });
      await w.write(new Uint8Array(1024));
      await w.close();
      await deleteFile('models/.probe').catch(() => {});
      return true;
    } catch { return false; }
  })());
}

export async function modelResponse(url: string, cacheName = 'transformers-cache'): Promise<Response | undefined> {
  const f = await completeFile(url);
  if (f && f.size > 0) return new Response(f, { headers: { 'content-length': String(f.size), 'content-type': url.endsWith('.json') ? 'application/json' : 'application/octet-stream' } });
  try { if ('caches' in self) return (await (await caches.open(cacheName)).match(url)) ?? undefined; } catch { /* kein Cache */ }
  return undefined;
}

/** Größe einer gespeicherten Modelldatei in Bytes (0 = fehlt) */
export async function modelSize(url: string, cacheName = 'transformers-cache'): Promise<number> {
  const f = await completeFile(url);
  if (f && f.size > 0) return f.size;
  try {
    if (!('caches' in self)) return 0;
    const r = await (await caches.open(cacheName)).match(url);
    if (!r) return 0;
    return Number(r.headers.get('content-length')) || 1;
  } catch { return 0; }
}

/** Für transformers.js: eigener Cache (nur lesen – geschrieben wird beim Download im Download-Center) */
export const opfsModelCache = (cacheName = 'transformers-cache') => ({
  match: (req: string | Request) => modelResponse(typeof req === 'string' ? req : req.url, cacheName),
  put: async () => { /* Modelle kommen nur über das Download-Center */ },
});

/** Datei herunterladen und stückweise in den Datei-Speicher schreiben */
export async function downloadModelFile(url: string, onChunk: (bytes: number) => void, signal?: AbortSignal) {
  let sent = 0;
  try {
    await downloadTo(url, await opfsWritable(), (n) => { sent += n; onChunk(n); }, signal);
  } catch (e: any) {
    // Datei-Speicher hängt mitten im Download → einmal neu in den Ausweichspeicher
    if (signal?.aborted || !/Datei-Speicher/.test(String(e?.message))) throw e;
    opfsWrites = Promise.resolve(false);
    onChunk(-sent);
    await downloadTo(url, false, onChunk, signal);
  }
}
async function downloadTo(url: string, opfs: boolean, onChunk: (bytes: number) => void, signal?: AbortSignal) {
  const { openFileWriter } = await import('../storage/files');
  const res = await fetch(url, { signal, credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error(`${url.split('/').pop()}: HTTP ${res.status}`);
  const w = opfs ? await openFileWriter(modelPath(url), { timeoutMs: 60000 }) : await idbWriter(modelPath(url));
  const rd = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      await w.write(value);
      onChunk(value.length);
    }
    await w.close();
    await markDone(url, opfs);
  } catch (e) { rd.cancel().catch(() => {}); await w.abort().catch(() => {}); throw e; }
}

/** Datei aus einem ZIP o. ä. speichern */
export async function saveModelFile(url: string, data: Uint8Array | Blob) {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
  const opfs = await opfsWritable();
  if (opfs) { const { writeFile } = await import('../storage/files'); await writeFile(modelPath(url), blob); }
  else { const w = await idbWriter(modelPath(url)); for (let o = 0; o < blob.size; o += PART) await w.write(new Uint8Array(await blob.slice(o, o + PART).arrayBuffer())); await w.close(); }
  await markDone(url, opfs);
}
async function markDone(url: string, opfs: boolean) {
  if (!opfs) { await (await idb()).blobs.put({ path: okMark(url), blob: new Blob(['1']) }); return; }
  const { writeFile } = await import('../storage/files');
  await writeFile(okMark(url), new Blob(['1']));
}

export async function deleteModelFile(url: string, cacheName = 'transformers-cache') {
  const { deleteFile } = await import('../storage/files');
  await idbClear(modelPath(url)).catch(() => {});
  await (await idb()).blobs.delete(okMark(url)).catch(() => {});
  const late = <T,>(p: Promise<T>) => Promise.race([p, new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
  await late(deleteFile(okMark(url)));
  await late(deleteFile(modelPath(url)));
  try { if ('caches' in self) await (await caches.open(cacheName)).delete(url); } catch { /* egal */ }
}
