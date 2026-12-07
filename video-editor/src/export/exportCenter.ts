// Export-Center (reine Funktionen + Protokoll): Größenschätzung, ProRes-Profile, Export-Protokoll
export type BitrateMode = 'variable' | 'constant';
export type ExportCodec = 'h264' | 'hevc' | 'prores';

/** ProRes-Profile (prores_ks): Bits pro Pixel und Bild, abgeleitet aus den Apple-Nennraten bei 1920×1080, 29,97 fps */
export const PRORES_PROFILES = [
  { id: 0, label: 'Proxy', mbps1080: 45 },
  { id: 1, label: 'LT', mbps1080: 102 },
  { id: 2, label: '422', mbps1080: 147 },
  { id: 3, label: 'HQ', mbps1080: 220 },
] as const;
export type ProResProfile = 0 | 1 | 2 | 3;

export function proresBitrate(W: number, H: number, fps: number, profile: ProResProfile): number {
  const p = PRORES_PROFILES[profile];
  return p.mbps1080 * 1e6 * ((W * H * fps) / (1920 * 1080 * 29.97));
}

/** Geschätzte Dateigröße in Bytes. H.264/HEVC: Video-Bitrate + AAC 192 kbit/s (+1 % Container). ProRes: Nennrate + PCM 16 bit Stereo. */
export function estimateBytes(o: { codec: ExportCodec; bitrate: number; W: number; H: number; fps: number; seconds: number; prores?: ProResProfile }): number {
  if (o.codec === 'prores') {
    const v = proresBitrate(o.W, o.H, o.fps, o.prores ?? 0);
    return Math.round(((v + 48000 * 16 * 2) * o.seconds) / 8 * 1.01);
  }
  return Math.round(((o.bitrate + 192000) * o.seconds) / 8 * 1.01);
}

// ── Protokoll (nur auf diesem Gerät, letzte 50 Einträge) ──
export interface ExportLogEntry {
  at: number; project: string; kind: 'einzeln' | 'format' | 'warteschlange';
  ok: boolean; error?: string;
  W?: number; H?: number; fps?: number; codec?: string; mode?: string; bitrate?: number;
  seconds?: number; duration?: number; bytes?: number; estimate?: number; method?: string; file?: string;
}
const KEY = 'seacut.exportLog';
export function readLog(): ExportLogEntry[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function addLog(e: Omit<ExportLogEntry, 'at'>): ExportLogEntry[] {
  const list = [{ ...e, at: Date.now() }, ...readLog()].slice(0, 50);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* voll/privat: Protokoll nur für diese Sitzung */ }
  return list;
}
export function clearLog() { try { localStorage.removeItem(KEY); } catch { /* egal */ } }

/** Protokoll als CSV (zum Teilen/Archivieren) */
export function logCsv(list: ExportLogEntry[]): string {
  const head = ['Datum', 'Projekt', 'Art', 'Ergebnis', 'Auflösung', 'fps', 'Codec', 'Modus', 'Mbit/s', 'Länge s', 'Dauer s', 'Größe MB', 'Schätzung MB', 'Datei'];
  const q = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = list.map((e) => [new Date(e.at).toISOString(), e.project, e.kind, e.ok ? 'ok' : `Fehler: ${e.error ?? ''}`, e.W ? `${e.W}x${e.H}` : '', e.fps ?? '', e.codec ?? '', e.mode ?? '',
    e.bitrate ? (e.bitrate / 1e6).toFixed(1) : '', e.duration?.toFixed(1) ?? '', e.seconds?.toFixed(1) ?? '', e.bytes ? (e.bytes / 1e6).toFixed(1) : '', e.estimate ? (e.estimate / 1e6).toFixed(1) : '', e.file ?? ''].map(q).join(';'));
  return [head.map(q).join(';'), ...rows].join('\n');
}
