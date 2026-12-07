// Technische Daten aus MP4/MOV lesen (iPhone & Kameras), ohne die ganze Datei zu laden:
// Auflösung, Bildrate, Codec (H.264/HEVC/ProRes), HDR (HLG/PQ), Dolby Vision, Farbraum, Gerät/Objektiv.
// Grenzen: Apple Log ist im Container nicht eindeutig markiert → nur „vermutlich Log“ (ProRes + BT.2020 ohne HLG/PQ).

export interface MediaInfo {
  width?: number; height?: number; fps?: number; duration?: number;
  codec?: string; codecLabel?: string; prores?: boolean;
  primaries?: number; transfer?: number; matrix?: number; fullRange?: boolean;
  hdr?: 'HLG' | 'HDR10 (PQ)' | null; dolbyVision?: boolean; logGuess?: boolean;
  make?: string; model?: string; lens?: string; software?: string; audio?: string;
}

const PRORES: Record<string, string> = { apco: 'ProRes 422 Proxy', apcs: 'ProRes 422 LT', apcn: 'ProRes 422', apch: 'ProRes 422 HQ', ap4h: 'ProRes 4444', ap4x: 'ProRes 4444 XQ' };
const CODECS: Record<string, string> = { avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC (H.265)', hev1: 'HEVC (H.265)', dvh1: 'HEVC + Dolby Vision', dvhe: 'HEVC + Dolby Vision', av01: 'AV1', vp09: 'VP9', mp4a: 'AAC', alac: 'Apple Lossless', lpcm: 'PCM', sowt: 'PCM', twos: 'PCM', ...PRORES };
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'edts']);

const u32 = (b: DataView, o: number) => b.getUint32(o);
const str4 = (b: DataView, o: number) => String.fromCharCode(b.getUint8(o), b.getUint8(o + 1), b.getUint8(o + 2), b.getUint8(o + 3));

/** moov-Box aus der Datei holen (liegt am Anfang oder am Ende; nur Kopfzeilen werden gelesen) */
export async function readMoov(blob: Blob): Promise<DataView | null> {
  let pos = 0;
  for (let guard = 0; guard < 64 && pos + 8 <= blob.size; guard++) {
    const h = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
    let size = u32(h, 0); const type = str4(h, 4);
    if (size === 1) size = Number(h.getBigUint64(8)); else if (size === 0) size = blob.size - pos;
    if (size < 8) return null;
    if (type === 'moov') return size > 64e6 ? null : new DataView(await blob.slice(pos, pos + size).arrayBuffer());
    pos += size;
  }
  return null;
}

/** moov auswerten (rein, testbar) */
export function parseMoov(v: DataView): MediaInfo {
  const info: MediaInfo = {};
  let curHandler = '', mdhdScale = 0, mdhdDur = 0, sampleCount = 0;
  const keys: string[] = [];
  const meta: Record<string, string> = {};
  const walk = (start: number, end: number) => {
    let p = start;
    while (p + 8 <= end) {
      let size = u32(v, p); const type = str4(v, p + 4); let hdr = 8;
      if (size === 1) { size = Number(v.getBigUint64(p + 8)); hdr = 16; }
      if (size < 8 || p + size > end) break;
      const body = p + hdr, stop = p + size;
      if (CONTAINERS.has(type)) walk(body, stop);
      else if (type === 'trak') walk(body, stop);
      else if (type === 'mvhd') { const ver = v.getUint8(body); const ts = u32(v, body + (ver ? 20 : 12)); const du = ver ? Number(v.getBigUint64(body + 24)) : u32(v, body + 16); if (ts) info.duration = du / ts; }
      else if (type === 'hdlr') curHandler = str4(v, body + 8);
      else if (type === 'mdhd') { const ver = v.getUint8(body); mdhdScale = u32(v, body + (ver ? 20 : 12)); mdhdDur = ver ? Number(v.getBigUint64(body + 24)) : u32(v, body + 16); }
      else if (type === 'tkhd') {
        const ver = v.getUint8(body); const o = body + (ver ? 88 : 76);
        const w = u32(v, o) / 65536, h = u32(v, o + 4) / 65536;
        if (w > 0 && h > 0 && !info.width) { info.width = Math.round(w); info.height = Math.round(h); }
      }
      else if (type === 'stsd') {
        const entry = body + 8; const fmt = str4(v, entry + 4);
        if (curHandler === 'vide') {
          info.codec = fmt; info.codecLabel = CODECS[fmt] ?? fmt; info.prores = fmt in PRORES;
          if (fmt === 'dvh1' || fmt === 'dvhe') info.dolbyVision = true;
          // Visual Sample Entry: 8 (Kopf) + 78 Bytes, danach Unter-Boxen (colr, dvcC, hvcC …)
          const esize = u32(v, entry);
          const w = v.getUint16(entry + 32), h = v.getUint16(entry + 34);
          if (w && h && !info.width) { info.width = w; info.height = h; }
          walkEntry(entry + 86, Math.min(entry + esize, stop));
        } else if (curHandler === 'soun' && !info.audio) info.audio = CODECS[fmt] ?? fmt;
      }
      else if (type === 'stts' && curHandler === 'vide') { const n = u32(v, body + 4); let s = 0; for (let i = 0; i < n; i++) s += u32(v, body + 8 + i * 8); sampleCount = s; if (mdhdScale && mdhdDur) info.fps = Math.round((sampleCount / (mdhdDur / mdhdScale)) * 100) / 100; }
      else if (type === 'meta') walk(body + (str4(v, body + 4) === 'hdlr' ? 0 : 4), stop);
      else if (type === 'keys') { const n = u32(v, body + 4); let q = body + 8; for (let i = 0; i < n && q + 8 <= stop; i++) { const ks = u32(v, q); keys.push(new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + q + 8, ks - 8))); q += ks; } }
      else if (type === 'ilst') { let q = body; while (q + 8 <= stop) { const is = u32(v, q); const idx = u32(v, q + 4); const d = q + 8; if (is < 8) break; if (str4(v, d + 4) === 'data' && keys[idx - 1]) { const ds = u32(v, d); meta[keys[idx - 1]] = new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + d + 16, Math.max(0, ds - 16))); } q += is; } }
      p += size;
    }
  };
  const walkEntry = (start: number, end: number) => {
    let p = start;
    while (p + 8 <= end) {
      const size = u32(v, p); const type = str4(v, p + 4);
      if (size < 8 || p + size > end) break;
      if (type === 'colr' && str4(v, p + 8) === 'nclx') { info.primaries = v.getUint16(p + 12); info.transfer = v.getUint16(p + 14); info.matrix = v.getUint16(p + 16); info.fullRange = !!(v.getUint8(p + 18) & 0x80); }
      if (type === 'colr' && str4(v, p + 8) === 'nclc') { info.primaries = v.getUint16(p + 12); info.transfer = v.getUint16(p + 14); info.matrix = v.getUint16(p + 16); }
      if (type === 'dvcC' || type === 'dvvC' || type === 'dvwC') info.dolbyVision = true;
      p += size;
    }
  };
  walk(0, v.byteLength);
  info.hdr = info.transfer === 18 ? 'HLG' : info.transfer === 16 ? 'HDR10 (PQ)' : null;
  info.logGuess = !!info.prores && info.primaries === 9 && !info.hdr && info.transfer !== 1;
  info.make = meta['com.apple.quicktime.make']; info.model = meta['com.apple.quicktime.model'];
  info.lens = meta['com.apple.quicktime.camera.lens_model'] ?? meta['com.apple.quicktime.camera.focal_length.35mm_equivalent'];
  info.software = meta['com.apple.quicktime.software'];
  return info;
}

export async function mediaInfo(blob: Blob): Promise<MediaInfo | null> {
  try { const m = await readMoov(blob); return m ? parseMoov(m) : null; } catch { return null; }
}

/** Kurzbeschreibung fürs Info-Feld, z. B. „3840×2160 · 59,94 fps · ProRes 422 HQ · HLG (HDR) · iPhone 16 Pro Max“ */
export function describe(i: MediaInfo): string {
  const parts: string[] = [];
  if (i.width && i.height) parts.push(`${i.width}×${i.height}`);
  if (i.fps) parts.push(`${i.fps.toLocaleString('de-DE')} fps`);
  if (i.codecLabel) parts.push(i.codecLabel);
  if (i.dolbyVision) parts.push('Dolby Vision');
  if (i.hdr) parts.push(`${i.hdr} (HDR)`);
  else if (i.logGuess) parts.push('vermutlich Log (Apple Log?)');
  else if (i.primaries === 1) parts.push('Rec.709 (SDR)');
  if (i.model) parts.push(i.model + (i.lens ? ` · ${i.lens}` : ''));
  return parts.join(' · ');
}
