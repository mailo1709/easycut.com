// Mischpult-Rechnung: Fader-Kurve, dB, Pegel, Lautheit (EBU R128 / ITU-R BS.1770)

export const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));
export const gainToDb = (g: number) => (g <= 0.001 ? -Infinity : 20 * Math.log10(g));

/**
 * Fader-Kurve wie an einem echten Mischpult: oberes Viertel 0…+6 dB, Mitte −24…0 dB, unten bis aus.
 * pos 0 = aus, 0.75 = 0 dB, 1 = +6 dB
 */
export function posToDb(pos: number): number {
  const p = Math.max(0, Math.min(1, pos));
  if (p >= 0.75) return ((p - 0.75) / 0.25) * 6;
  if (p >= 0.25) return -24 + ((p - 0.25) / 0.5) * 24;
  if (p <= 0.005) return -Infinity;
  return -60 + (p / 0.25) * 36;
}
export function dbToPos(db: number): number {
  if (!isFinite(db) || db <= -60) return 0;
  if (db >= 0) return 0.75 + (Math.min(6, db) / 6) * 0.25;
  if (db >= -24) return 0.25 + ((db + 24) / 24) * 0.5;
  return ((db + 60) / 36) * 0.25;
}
export const fmtDb = (db: number) => (!isFinite(db) ? '−∞' : (db > 0.05 ? '+' : db < -0.05 ? '−' : '') + Math.abs(db).toFixed(1));

/** Spitzen- und Effektivpegel (dBFS) aus Abtastwerten */
export function levels(x: Float32Array): { peak: number; rms: number } {
  let p = 0, s = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; s += x[i] * x[i]; }
  return { peak: gainToDb(p), rms: gainToDb(Math.sqrt(s / Math.max(1, x.length))) };
}
/** Pegel → Balkenhöhe 0..1 (−60…0 dBFS) */
export const meterPos = (db: number) => (!isFinite(db) ? 0 : Math.max(0, Math.min(1, (db + 60) / 60)));

// ── Lautheit nach ITU-R BS.1770 (K-Filter, 400-ms-Blöcke, Schwellen −70 LUFS und −10 LU) ──
function kFilter(fs: number) {
  // Stufe 1: Höhen-Anhebung (Kopf-Effekt), Stufe 2: Hochpass (RLB)
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416), Q1 = 0.7071752369554196;
  let a0 = 1 + K / Q1 + K * K;
  const s1 = { b0: (Vh + (Vb * K) / Q1 + K * K) / a0, b1: (2 * (K * K - Vh)) / a0, b2: (Vh - (Vb * K) / Q1 + K * K) / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q1 + K * K) / a0 };
  K = Math.tan((Math.PI * 38.13547087602444) / fs);
  const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  const s2 = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q2 + K * K) / a0 };
  return [s1, s2];
}
function biquad(x: Float32Array, c: { b0: number; b1: number; b2: number; a1: number; a2: number }): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** Integrierte Lautheit (LUFS) und Spitzenpegel (dBFS) – Kanäle als Liste von Abtastwerten */
export function loudness(channels: Float32Array[], fs: number): { lufs: number; peak: number } {
  const [s1, s2] = kFilter(fs);
  const f = channels.map((ch) => biquad(biquad(ch, s1), s2));
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
  const n = channels[0]?.length ?? 0;
  const block = Math.round(0.4 * fs), step = Math.round(0.1 * fs);
  const zs: number[] = [];
  for (let s = 0; s + block <= n; s += step) {
    let z = 0;
    for (const ch of f) { let sum = 0; for (let i = s; i < s + block; i++) sum += ch[i] * ch[i]; z += sum / block; }
    zs.push(z);
  }
  if (!zs.length) return { lufs: -Infinity, peak: gainToDb(peak) };
  const L = (z: number) => -0.691 + 10 * Math.log10(z);
  const abs = zs.filter((z) => L(z) > -70);
  if (!abs.length) return { lufs: -Infinity, peak: gainToDb(peak) };
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((z) => L(z) > rel);
  return { lufs: L(gated.reduce((a, b) => a + b, 0) / gated.length), peak: gainToDb(peak) };
}

/** Ziel-Lautheiten */
export const LOUDNESS_TARGETS: { id: string; label: string; lufs: number; hint: string }[] = [
  { id: 'social', label: 'TikTok & Reels', lufs: -14, hint: 'laut und klar, wie die meisten Videos' },
  { id: 'youtube', label: 'YouTube', lufs: -14, hint: 'Standard bei YouTube' },
  { id: 'ruhig', label: 'Ruhig', lufs: -18, hint: 'für Doku oder Musik mit viel Dynamik' },
];

// ── Kompressor je Spur ──
import type { TrackComp } from '../types';
export const COMP_PRESETS: { id: string; label: string; comp: Omit<TrackComp, 'on'> }[] = [
  { id: 'sprache', label: '🎙 Sprache', comp: { threshold: -24, ratio: 3, attack: 0.005, release: 0.15, makeup: 6 } },
  { id: 'musik', label: '🎵 Musik sanft', comp: { threshold: -18, ratio: 2, attack: 0.02, release: 0.3, makeup: 3 } },
  { id: 'stark', label: '💥 Stark', comp: { threshold: -30, ratio: 6, attack: 0.003, release: 0.1, makeup: 10 } },
];
export const DEFAULT_COMP: TrackComp = { on: true, ...COMP_PRESETS[0].comp };
/** Statische Kennlinie (ohne Knie): Ausgangspegel in dB für einen Eingangspegel in dB */
export function compCurveDb(c: Omit<TrackComp, 'on'>, inDb: number): number {
  const out = inDb <= c.threshold ? inDb : c.threshold + (inDb - c.threshold) / Math.max(1, c.ratio);
  return out + c.makeup;
}
