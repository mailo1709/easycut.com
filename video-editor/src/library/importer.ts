import { db } from '../db/db';
import { mediaInfo, describe } from './mediaInfo';
import { requestPersist } from '../storage/persist';
import { writeFile, hasOpfs } from '../storage/files';
import type { Asset, AssetCategory, AssetKind } from '../types';
import { uid } from '../types';
import { makeImageThumb, makeVideoThumb, probeAudio } from './thumbs';
import { saveAssets, saveAsset } from './assetStore';

export interface ImportProgress { phase: string; done: number; total: number }

const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|aif|aiff|caf)$/i;
const IMG_RE = /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i;
const VID_RE = /\.(mp4|mov|m4v|webm|3gp)$/i;

export function kindOf(name: string, mime = ''): AssetKind | null {
  if (AUDIO_RE.test(name) || mime.startsWith('audio/')) return 'audio';
  if (IMG_RE.test(name) || mime.startsWith('image/')) return 'image';
  if (VID_RE.test(name) || mime.startsWith('video/')) return 'video';
  return null;
}

const MOOD_ALIASES: Record<string, string> = {
  spannend: 'spannend', suspense: 'spannend', tension: 'spannend', thriller: 'spannend',
  traurig: 'traurig', sad: 'traurig', melancholic: 'traurig', emotional: 'traurig',
  episch: 'episch', epic: 'episch', cinematic: 'episch', heroic: 'episch',
  chill: 'chill', lofi: 'chill', relax: 'chill', calm: 'chill', ambient: 'chill',
  horror: 'horror', scary: 'horror', creepy: 'horror', dark: 'horror',
  lustig: 'lustig', funny: 'lustig', happy: 'lustig', comedy: 'lustig', quirky: 'lustig',
};
const SFX_ALIASES: Record<string, string> = {
  whoosh: 'whoosh', swoosh: 'whoosh', swish: 'whoosh', transition: 'whoosh',
  hit: 'hit', impact: 'hit', punch: 'hit', boom: 'hit', thud: 'hit',
  riser: 'riser', rise: 'riser', buildup: 'riser', uplifter: 'riser',
  ambience: 'ambience', ambient: 'ambience', atmosphere: 'ambience', atmo: 'ambience', ocean: 'ambience',
  ui: 'ui', click: 'ui', pop: 'ui', notification: 'ui', interface: 'ui', button: 'ui',
};

function normCategory(c?: string): AssetCategory | undefined {
  if (!c) return undefined;
  const x = c.toLowerCase();
  if (['music', 'musik', 'songs'].includes(x)) return 'music';
  if (['sfx', 'sounds', 'sound', 'soundeffekte', 'effects'].includes(x)) return 'sfx';
  if (['image', 'images', 'bilder', 'backgrounds', 'hintergruende', 'hintergründe', 'photos'].includes(x)) return 'image';
  if (['overlay', 'overlays'].includes(x)) return 'overlay';
  if (['video', 'videos', 'broll', 'b-roll', 'stock'].includes(x)) return 'video';
  return undefined;
}

/** Kategorie/Unterkategorie aus Ordnernamen ableiten (für ZIPs ohne library.json) */
function inferFromPath(name: string, kind: AssetKind): { category: AssetCategory; sub?: string } {
  const parts = name.toLowerCase().split('/');
  let category: AssetCategory | undefined;
  let sub: string | undefined;
  for (const p of parts) {
    category = category ?? normCategory(p);
    sub = sub ?? MOOD_ALIASES[p] ?? SFX_ALIASES[p];
  }
  if (!category) category = kind === 'image' ? 'image' : kind === 'video' ? 'overlay' : 'music';
  if (category === 'music' && sub && !MOOD_ALIASES[sub]) sub = undefined;
  return { category, sub };
}

function prettyTitle(name: string) {
  return name.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildSearch(a: Pick<Asset, 'title' | 'tags' | 'sub' | 'author'>) {
  return [a.title, a.sub, a.author, ...(a.tags || [])].filter(Boolean).join(' ').toLowerCase();
}

/** ZIP-Paket importieren (mit oder ohne library.json) */
export async function importZip(file: File, onProgress: (p: ImportProgress) => void): Promise<number> {
  if (!(await hasOpfs())) throw new Error('Dieser Browser-Modus hat kein OPFS (privater Modus?). ZIP-Import benötigt OPFS.');
  const packId = (file.name.replace(/\.zip$/i, '').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'paket') ;
  const worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
  const result = await new Promise<any>((res, rej) => {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress({ phase: m.phase === 'unzip' ? 'Entpacken' : 'Vorschaubilder', done: m.done, total: m.total });
      else if (m.type === 'done') res(m);
      else if (m.type === 'error') rej(new Error(m.error));
    };
    worker.onerror = (e) => rej(new Error(e.message || 'Import-Worker-Fehler'));
    worker.postMessage({ file, packId, makeThumbs: true });
  });
  worker.terminate();

  const written: { name: string; path: string; size: number }[] = result.written;
  const byName = new Map(written.map((w) => [w.name, w]));
  // library.json kann in einem Unterordner liegen → Pfade relativ dazu auflösen
  let lib: any = null;
  try { lib = result.libraryJson ? JSON.parse(result.libraryJson) : null; } catch { lib = null; }
  const resolve = (f?: string) => {
    if (!f) return undefined;
    if (byName.has(f)) return byName.get(f);
    for (const w of written) if (w.name.endsWith('/' + f)) return w;
    return undefined;
  };

  const assets: Asset[] = [];
  const used = new Set<string>();
  const now = Date.now();
  if (lib && Array.isArray(lib.items)) {
    for (const it of lib.items) {
      const w = resolve(it.file);
      if (!w) continue;
      used.add(w.name);
      const kind: AssetKind = (it.type as AssetKind) || kindOf(w.name) || 'audio';
      const inferred = inferFromPath(w.name, kind);
      const category = normCategory(it.category) ?? inferred.category;
      let sub: string | undefined = it.mood ?? it.sub ?? it.subcategory;
      sub = sub ? (category === 'music' ? MOOD_ALIASES[sub.toLowerCase()] : SFX_ALIASES[sub.toLowerCase()]) ?? sub.toLowerCase() : inferred.sub;
      const tw = resolve(it.thumb);
      if (tw) used.add(tw.name);
      const genThumb = result.thumbs[w.name];
      const a: Asset = {
        id: `${packId}:${it.id ?? w.name}`,
        kind, category, sub,
        title: it.title || prettyTitle(w.name),
        tags: Array.isArray(it.tags) ? it.tags.map(String) : typeof it.tags === 'string' ? it.tags.split(/[,\s]+/).filter(Boolean) : [],
        search: '',
        duration: it.duration ? Number(it.duration) : undefined,
        width: it.width ?? genThumb?.width, height: it.height ?? genThumb?.height,
        path: w.path,
        thumbPath: tw?.path ?? genThumb?.thumb,
        peaks: Array.isArray(it.peaks) ? it.peaks : undefined,
        bpm: it.bpm ? Math.round(Number(it.bpm)) : undefined,
        genre: it.genre,
        source: it.source, sourceUrl: it.sourceUrl ?? it.url, author: it.author ?? it.creator,
        license: it.license, licenseUrl: it.licenseUrl,
        favorite: 0, pack: packId, size: w.size, createdAt: now,
      };
      a.search = buildSearch(a);
      assets.push(a);
    }
  }
  // Dateien ohne Eintrag in library.json trotzdem übernehmen
  for (const w of written) {
    if (used.has(w.name) || /(^|\/)thumbs\//.test(w.name)) continue;
    const kind = kindOf(w.name);
    if (!kind) continue;
    const { category, sub } = inferFromPath(w.name, kind);
    const genThumb = result.thumbs[w.name];
    const a: Asset = {
      id: `${packId}:${w.name}`, kind, category, sub,
      title: prettyTitle(w.name), tags: [], search: '',
      path: w.path, thumbPath: genThumb?.thumb, width: genThumb?.width, height: genThumb?.height,
      license: lib?.license, source: lib?.source,
      favorite: 0, pack: packId, size: w.size, createdAt: now,
    };
    a.search = buildSearch(a);
    assets.push(a);
  }
  // Favoriten bei Re-Import behalten
  const existing = await db.assets.bulkGet(assets.map((a) => a.id));
  existing.forEach((ex, i) => { if (ex) assets[i].favorite = ex.favorite; });
  for (let i = 0; i < assets.length; i += 1000) {
    await saveAssets(assets.slice(i, i + 1000));
    onProgress({ phase: 'Datenbank', done: Math.min(assets.length, i + 1000), total: assets.length });
  }
  await db.packs.put({ id: packId, name: lib?.name || file.name, importedAt: now, count: assets.length, bytes: assets.reduce((n, a) => n + (a.size || 0), 0), source: 'zip' });
  return assets.length;
}

/** Einzelne Dateien (Fotos-App / Dateien-App) importieren */
export async function importFiles(files: File[], category: AssetCategory | 'auto', onProgress?: (p: ImportProgress) => void): Promise<Asset[]> {
  const out: Asset[] = [];
  let i = 0;
  // Beim Import einmal um dauerhaften Speicher bitten (sonst darf der Browser bei Platzmangel löschen)
  requestPersist().catch(() => {});
  for (const f of files) {
    i++;
    onProgress?.({ phase: 'Importieren', done: i, total: files.length });
    const kind = kindOf(f.name, f.type);
    if (!kind) continue;
    const id = uid();
    const ext = (f.name.match(/\.[^.]+$/)?.[0] || (kind === 'image' ? '.jpg' : kind === 'video' ? '.mp4' : '.m4a')).toLowerCase();
    const path = `media/user/${id}${ext}`;
    await writeFile(path, f);
    const a: Asset = {
      id, kind,
      category: category === 'auto' ? (kind === 'audio' ? 'music' : 'user') : category,
      title: prettyTitle(f.name), tags: [], search: '', path, favorite: 0, pack: 'user', size: f.size, createdAt: Date.now(),
    };
    try {
      if (kind === 'image') {
        const t = await makeImageThumb(f);
        a.width = t.width; a.height = t.height;
        a.thumbPath = `thumbs/user/${id}.jpg`;
        await writeFile(a.thumbPath, t.blob);
      } else if (kind === 'video') {
        const t = await makeVideoThumb(f);
        a.width = t.width; a.height = t.height; a.duration = t.duration;
        a.thumbPath = `thumbs/user/${id}.jpg`;
        // Technische Daten (iPhone: ProRes, Dolby Vision, HLG, Log, Objektiv) direkt aus dem Container
        const mi = await mediaInfo(f);
        if (mi) {
          a.tech = { fps: mi.fps, codec: mi.codecLabel, hdr: mi.hdr, dolbyVision: mi.dolbyVision, logGuess: mi.logGuess, model: mi.model, lens: mi.lens, summary: describe(mi) };
          a.tags = [...new Set([...a.tags, ...(mi.hdr || mi.dolbyVision ? ['hdr'] : []), ...(mi.logGuess ? ['log'] : []), ...(mi.prores ? ['prores'] : []), ...(mi.fps && mi.fps >= 100 ? ['zeitlupe'] : [])])];
        }
        await writeFile(a.thumbPath, t.blob);
      } else {
        const p = await probeAudio(f);
        a.duration = p.duration; a.peaks = p.peaks;
      }
    } catch (e) {
      console.warn('Thumbnail fehlgeschlagen', e);
    }
    await saveAsset(a);
    out.push(a);
  }
  return out;
}

/** Eine einzelne Blob-Datei (z. B. Voiceover-Aufnahme) als Asset speichern */
export async function saveBlobAsset(blob: Blob, opts: { title: string; category: AssetCategory; ext: string; duration?: number; peaks?: number[] }): Promise<Asset> {
  const id = uid();
  const path = `media/${opts.category}/${id}${opts.ext}`;
  await writeFile(path, blob);
  const a: Asset = {
    id, kind: 'audio', category: opts.category, title: opts.title, tags: [], search: '', path,
    duration: opts.duration, peaks: opts.peaks, favorite: 0, pack: opts.category, size: blob.size, createdAt: Date.now(),
  };
  await saveAsset(a);
  return a;
}
