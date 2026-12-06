// Keyframes, Geschwindigkeitskurven und Rückwärts – reine Funktionen (Vorschau, Export, Audio, Tests)
import type { Clip, KeyEase, Keyframe, SpeedCurve, Transform } from '../types';

export const IDENTITY: Transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };

/** Bewegungskurven für Keyframes (u = 0..1 → 0..1; „Federn“/„Elastisch“ schwingen kurz über) */
export const KEY_EASES: { id: KeyEase; label: string }[] = [
  { id: 'linear', label: 'Gleichmäßig' }, { id: 'ease', label: 'Weich' }, { id: 'in', label: 'Beschleunigen' }, { id: 'out', label: 'Abbremsen' },
  { id: 'bounce', label: 'Federn' }, { id: 'elastic', label: 'Elastisch' }, { id: 'hold', label: 'Sprung' },
  { id: 'spring', label: 'Feder (sanft)' }, { id: 'expo', label: 'Schnell & weich' }, { id: 'back', label: 'Ausholen' }, { id: 'smooth', label: 'Butterweich' },
  { id: 'custom', label: '✏️ Eigene Kurve' },
];

/** Kubische Bézier-Kurve (wie CSS cubic-bezier): x nach u auflösen, y zurückgeben */
export function bezierEase(b: [number, number, number, number], u: number): number {
  const [x1, y1, x2, y2] = b;
  const X = (s: number) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  const Y = (s: number) => 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
  let lo = 0, hi = 1, s = u;
  for (let i = 0; i < 30; i++) { s = (lo + hi) / 2; if (X(s) < u) lo = s; else hi = s; }
  return Y(s);
}
export const DEFAULT_BEZ: [number, number, number, number] = [0.42, 0, 0.58, 1];
export function easeKey(kind: KeyEase | undefined, u: number, bez?: [number, number, number, number]): number {
  u = Math.max(0, Math.min(1, u));
  switch (kind) {
    case 'custom': return u <= 0 || u >= 1 ? u : bezierEase(bez ?? DEFAULT_BEZ, u);
    case 'linear': return u;
    case 'in': return u * u * u;
    case 'out': return 1 - Math.pow(1 - u, 3);
    case 'bounce': { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); }
    case 'elastic': return u === 0 || u === 1 ? u : Math.pow(2, -10 * u) * Math.sin((u * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    case 'hold': return u < 1 ? 0 : 1;
    case 'spring': return u === 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(u * 4.5 * Math.PI);
    case 'expo': return u === 1 ? 1 : 1 - Math.pow(2, -10 * u);
    case 'back': { const c1 = 1.70158, c3 = c1 + 1; return c3 * u * u * u - c1 * u * u; }
    case 'smooth': return u * u * u * (u * (u * 6 - 15) + 10);
    default: return u * u * (3 - 2 * u);
  }
}

/** Transformation zur Zeit `local` (Sekunden ab Clip-Start) – Keyframes linear/weich interpoliert */
export function transformAt(c: Pick<Clip, 'transform' | 'keyframes'>, local: number): Transform {
  const base = { ...IDENTITY, ...c.transform };
  const ks = c.keyframes;
  if (!ks?.length) return base;
  const sorted = [...ks].sort((a, b) => a.t - b.t);
  if (local <= sorted[0].t) return pick(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (local >= last.t) return pick(last);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (local >= a.t && local <= b.t) {
      let u = (local - a.t) / Math.max(1e-6, b.t - a.t);
      u = easeKey(b.ease, u, b.bez);
      const L = (p: number, q: number) => p + (q - p) * u;
      return { x: L(a.x, b.x), y: L(a.y, b.y), scale: L(a.scale, b.scale), rotation: L(a.rotation, b.rotation), opacity: L(a.opacity, b.opacity) };
    }
  }
  return base;
}
const pick = (k: Keyframe): Transform => ({ x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, opacity: k.opacity });

/** Keyframe an Zeit t setzen/aktualisieren (Toleranz 1/30 s) */
export function upsertKeyframe(list: Keyframe[] | undefined, t: number, tr: Transform): Keyframe[] {
  const ks = [...(list ?? [])];
  const i = ks.findIndex((k) => Math.abs(k.t - t) < 1 / 30);
  const k: Keyframe = { ...tr, t, ease: ks[i]?.ease ?? 'ease', ...(ks[i]?.bez ? { bez: ks[i].bez } : {}) };
  if (i >= 0) ks[i] = k; else ks.push(k);
  return ks.sort((a, b) => a.t - b.t);
}

// ── Geschwindigkeitskurven: relative Geschwindigkeit s(u) über den Clip (u = 0..1) ──
export const SPEED_CURVES: { id: SpeedCurve; label: string; pts: number[] }[] = [
  { id: 'none', label: 'Konstant', pts: [1, 1] },
  { id: 'rampup', label: 'Schneller', pts: [0.4, 0.7, 1.3, 2.2] },
  { id: 'rampdown', label: 'Langsamer', pts: [2.2, 1.3, 0.7, 0.4] },
  { id: 'bullet', label: 'Bullet-Time', pts: [2, 2, 0.25, 0.25, 2, 2] },
  { id: 'montage', label: 'Montage', pts: [0.5, 1.8, 1.8, 0.5] },
  { id: 'flash', label: 'Flash-Ein', pts: [3, 0.6, 0.6, 0.6] },
];

/** Kurve: eingebaute Kurve (id) oder eigene Tempo-Keyframes (Liste relativer Geschwindigkeiten) */
type Curve = SpeedCurve | number[] | undefined;
function curvePts(id: Curve) {
  if (Array.isArray(id)) return id.length >= 2 ? id.map((v) => Math.max(0.05, v)) : [1, 1];
  return SPEED_CURVES.find((c) => c.id === id)?.pts ?? [1, 1];
}
const isConst = (id: Curve) => !id || id === 'none' || (id === 'custom') || (Array.isArray(id) && id.length < 2);
/** Kurve eines Clips (eigene Tempo-Keyframes, wenn gewählt) */
export function clipCurve(c: Pick<Clip, 'speedCurve' | 'speedPts'>): Curve {
  return c.speedCurve === 'custom' ? c.speedPts : c.speedCurve;
}
/** Hat der Clip eine wirksame Tempokurve? */
export function hasSpeedCurve(c: Pick<Clip, 'speedCurve' | 'speedPts'>): boolean { return !isConst(clipCurve(c)); }
export const DEFAULT_SPEED_PTS = [1, 1, 1, 1];

/** Relative Geschwindigkeit an Stelle u (stückweise linear) */
export function curveValue(id: Curve, u: number): number {
  const p = curvePts(id);
  const x = Math.max(0, Math.min(1, u)) * (p.length - 1);
  const i = Math.min(p.length - 2, Math.floor(x));
  return p[i] + (p[i + 1] - p[i]) * (x - i);
}

/** Integral von s über [0,u], normiert auf [0,1] → Anteil des verbrauchten Quellmaterials */
export function curveProgress(id: Curve, u: number, steps = 64): number {
  if (isConst(id)) return Math.max(0, Math.min(1, u));
  let total = 0, part = 0;
  for (let i = 0; i < steps; i++) {
    const v = curveValue(id, (i + 0.5) / steps) / steps;
    total += v;
    if ((i + 1) / steps <= u) part += v;
    else if (i / steps < u) part += v * ((u - i / steps) * steps);
  }
  return part / total;
}

/** Quellzeit für Timeline-Zeit t: berücksichtigt Tempo, Kurve und Rückwärts */
export function sourceTime(c: Pick<Clip, 'start' | 'duration' | 'inPoint' | 'speed' | 'speedCurve' | 'reverse' | 'freeze'> & Partial<Pick<Clip, 'speedPts'>>, t: number): number {
  if (c.freeze) return c.inPoint;
  const srcLen = c.duration * c.speed;
  const u = Math.max(0, Math.min(1, (t - c.start) / c.duration));
  let f = curveProgress(clipCurve(c), u);
  if (c.reverse) f = 1 - f;
  return c.inPoint + Math.max(0, Math.min(srcLen - 0.001, f * srcLen));
}

/** Momentane Abspielrate (für Audio-Automation) */
export function rateAt(c: Pick<Clip, 'speed' | 'speedCurve'> & Partial<Pick<Clip, 'speedPts'>>, u: number): number {
  const cv = clipCurve(c);
  if (isConst(cv)) return c.speed;
  const pts = curvePts(cv);
  const avg = pts.reduce((a, b, i) => (i ? a + (pts[i - 1] + b) / 2 : a), 0) / (pts.length - 1);
  return (c.speed * curveValue(cv, u)) / avg;
}

// ── Bewegungsunschärfe: Zwischenstellungen aus der echten Keyframe-Bewegung ──
/** Längste Verschlusszeit bei Stärke 1 (Sekunden) – entspricht etwa 360° bei 15 fps */
export const BLUR_MAX_SHUTTER = 1 / 15;
/**
 * Zeitpunkte (Sekunden ab Clip-Start), an denen der Clip für die Unschärfe gezeichnet wird.
 * Ohne Bewegung (oder ohne Unschärfe) nur der aktuelle Zeitpunkt.
 */
export function motionSamples(c: Pick<Clip, 'transform' | 'keyframes' | 'motionBlur'>, local: number): number[] {
  const s = c.motionBlur ?? 0;
  if (s <= 0 || (c.keyframes?.length ?? 0) < 2) return [local];
  const shutter = s * BLUR_MAX_SHUTTER;
  const t0 = Math.max(0, local - shutter);
  if (local - t0 < 1e-4) return [local];
  const a = transformAt(c, t0), b = transformAt(c, local);
  const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.scale - b.scale) * 0.5 + Math.abs(a.rotation - b.rotation) / 180;
  if (d < 0.002) return [local];
  const n = Math.max(2, Math.min(12, Math.ceil(d * 150)));
  return Array.from({ length: n }, (_, i) => local - (local - t0) * (i / (n - 1)));
}
