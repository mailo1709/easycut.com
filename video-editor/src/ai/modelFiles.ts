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
async function completeFile(url: string): Promise<File | null> {
  const f = await opfsFile(modelPath(url));
  return f && f.size > 0 && (await opfsFile(okMark(url))) ? f : null;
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
  const { openFileWriter } = await import('../storage/files');
  const res = await fetch(url, { signal, credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error(`${url.split('/').pop()}: HTTP ${res.status}`);
  const w = await openFileWriter(modelPath(url));
  const rd = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      await w.write(value);
      onChunk(value.length);
    }
    await w.close();
    await markDone(url);
  } catch (e) { await w.abort().catch(() => {}); throw e; }
}

/** Datei aus einem ZIP o. ä. speichern */
export async function saveModelFile(url: string, data: Uint8Array | Blob) {
  const { writeFile } = await import('../storage/files');
  await writeFile(modelPath(url), data instanceof Blob ? data : new Blob([data as BlobPart]));
  await markDone(url);
}
async function markDone(url: string) {
  const { writeFile } = await import('../storage/files');
  await writeFile(okMark(url), new Blob(['1']));
}

export async function deleteModelFile(url: string, cacheName = 'transformers-cache') {
  const { deleteFile } = await import('../storage/files');
  await deleteFile(okMark(url)).catch(() => {});
  await deleteFile(modelPath(url)).catch(() => {});
  try { if ('caches' in self) await (await caches.open(cacheName)).delete(url); } catch { /* egal */ }
}
