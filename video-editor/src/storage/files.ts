// Dateispeicher: OPFS (bevorzugt) mit IndexedDB-Fallback.
import { db } from '../db/db';

let opfsOk: boolean | null = null;
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { res: () => void; rej: (e: any) => void }>();

export async function hasOpfs(): Promise<boolean> {
  if (opfsOk !== null) return opfsOk;
  try {
    if (!navigator.storage?.getDirectory) return (opfsOk = false);
    const root = await navigator.storage.getDirectory();
    await root.getDirectoryHandle('media', { create: true });
    opfsOk = true;
  } catch {
    opfsOk = false;
  }
  return opfsOk;
}

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./opfs.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      e.data.ok ? p.res() : p.rej(new Error(e.data.error));
    };
    // Worker kaputt (lädt nicht / stürzt ab): offene Aufträge mit Fehler beenden statt ewig zu warten
    const fail = (why: string) => {
      for (const p of pending.values()) p.rej(new Error('Datei-Speicher: ' + why));
      pending.clear();
      worker?.terminate();
      worker = null;
      writesOk = Promise.resolve(false);
    };
    worker.onerror = (e) => { e.preventDefault?.(); fail(e.message || 'Worker-Fehler'); };
    worker.onmessageerror = () => fail('Nachricht nicht lesbar');
  }
  return worker;
}

/** Auftrag an den Schreib-Worker; mit `ms` endet ein hängender Auftrag nach dieser Zeit mit Fehler */
function callWorker(msg: any, transfer: Transferable[] = [], ms = 0): Promise<void> {
  const id = ++seq;
  return new Promise((res, rej) => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const done = (f: () => void) => { if (t) clearTimeout(t); f(); };
    pending.set(id, { res: () => done(res), rej: (e) => done(() => rej(e)) });
    if (ms) t = setTimeout(() => { if (pending.delete(id)) { writesOk = Promise.resolve(false); rej(new Error('Datei-Speicher antwortet nicht')); } }, ms);
    getWorker().postMessage({ ...msg, id }, transfer);
  });
}

/**
 * Schreibt der Datei-Speicher auf diesem Gerät wirklich? Kurzer Probelauf mit Zeitlimit, einmal pro Sitzung.
 * Auf manchen iPads antwortet der Schreib-Worker nicht – dann geht alles in die App-Datenbank (IndexedDB),
 * statt dass Downloads und Importe ewig bei 0 % stehen. Lesen prüft ohnehin beide Orte.
 */
let writesOk: Promise<boolean> | null = null;
export function opfsWritable(): Promise<boolean> {
  return (writesOk ??= (async () => {
    if (!(await hasOpfs())) return false;
    try {
      const sid = ++sidSeq;
      await callWorker({ op: 'open', path: '.probe', sid }, [], 8000);
      await callWorker({ op: 'chunk', sid, chunk: new Uint8Array(16).buffer }, [], 8000);
      await callWorker({ op: 'close', sid }, [], 8000);
      callWorker({ op: 'delete', path: '.probe' }, [], 8000).catch(() => {});
      return true;
    } catch (e) {
      console.warn('Datei-Speicher schreibt nicht – Ausweich auf App-Datenbank', e);
      return false;
    }
  })());
}
/** Nach einem Hänger mitten im Schreiben: ab jetzt die App-Datenbank nutzen */
export function markOpfsBroken() { writesOk = Promise.resolve(false); }

export async function writeFile(path: string, blob: Blob): Promise<void> {
  urlCache.delete(path);
  if (await opfsWritable()) return callWorker({ op: 'write', path, blob });
  await db.blobs.put({ path, blob });
}

const dirs = new Map<string, Promise<FileSystemDirectoryHandle>>();
function dirOf(parts: string[]): Promise<FileSystemDirectoryHandle> {
  const key = parts.join('/');
  let p = dirs.get(key);
  if (!p) {
    p = parts.length ? dirOf(parts.slice(0, -1)).then((d) => d.getDirectoryHandle(parts[parts.length - 1])) : navigator.storage.getDirectory();
    p.catch(() => dirs.delete(key));
    dirs.set(key, p);
  }
  return p;
}
async function getHandle(path: string): Promise<FileSystemFileHandle> {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop()!;
  return (await dirOf(parts)).getFileHandle(name);
}

export async function readFile(path: string): Promise<File | Blob> {
  let why = '';
  if (await hasOpfs()) {
    try {
      return await (await getHandle(path)).getFile();
    } catch (e: any) {
      why = ` (${e?.name || e})`;
    }
    // Zwischengespeicherte Ordner-Handles können veralten → einmal frisch von der Wurzel aus suchen
    try {
      dirs.clear();
      return await (await getHandle(path)).getFile();
    } catch (e: any) {
      why = ` (${e?.name || e})`; /* evtl. im Fallback gespeichert */
    }
  }
  const row = await db.blobs.get(path);
  if (!row) throw new Error('Datei nicht gefunden: ' + path + why);
  return row.blob;
}

export async function deleteFile(path: string) {
  urlCache.delete(path);
  if (await opfsWritable()) await callWorker({ op: 'delete', path }, [], 20000).catch(() => {});
  await db.blobs.delete(path);
}

export interface FileWriter { write(chunk: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }
let sidSeq = 0;
/** Datei stückweise schreiben (Downloads, Restore) – nie komplett im Arbeitsspeicher */
export async function openFileWriter(path: string, opts: { timeoutMs?: number } = {}): Promise<FileWriter> {
  urlCache.delete(path);
  if (await opfsWritable()) {
    const sid = ++sidSeq;
    const ms = opts.timeoutMs ?? 120000;
    await callWorker({ op: 'open', path, sid }, [], ms);
    return {
      write: (chunk) => {
        const buf = chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength ? chunk.buffer : chunk.slice().buffer;
        return callWorker({ op: 'chunk', sid, chunk: buf }, [buf as ArrayBuffer], ms);
      },
      close: () => callWorker({ op: 'close', sid }, [], ms),
      abort: () => callWorker({ op: 'abort', sid }, [], ms || 5000),
    };
  }
  const parts: BlobPart[] = [];
  return {
    write: async (c) => { parts.push(c.slice()); },
    close: async () => { await db.blobs.put({ path, blob: new Blob(parts) }); },
    abort: async () => { parts.length = 0; },
  };
}

const urlCache = new Map<string, Promise<string>>();
/** Neuen Object-URL erzwingen (der alte kann ungültig werden, wenn der Speicher die Datei neu öffnet) */
export function freshFileUrl(path: string): Promise<string> {
  urlCache.delete(path);
  return fileUrl(path);
}
/** Object-URL für eine gespeicherte Datei (gecacht) */
export function fileUrl(path: string): Promise<string> {
  let p = urlCache.get(path);
  if (!p) {
    p = readFile(path).then((b) => URL.createObjectURL(b));
    p.catch(() => urlCache.delete(path));
    urlCache.set(path, p);
  }
  return p;
}
