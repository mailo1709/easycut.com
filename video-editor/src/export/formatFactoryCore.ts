// Format-Fabrik (reine Rechenfunktionen): ein Projekt in mehreren Seitenverhältnissen, Ausschnitt folgt der Person,
// Texte in die sicheren Zonen. Das Original-Projekt bleibt unverändert – es entstehen nur Export-Kopien.
import type { Clip, Keyframe, ProjectData } from '../types';
import { applyFix, withSafe, type SafePlatform } from '../ai/doctor';

export interface FactoryFormat { id: string; label: string; w: number; h: number; hint: string; /** Sicherheitsbereich der Plattform (Hochformat) */ safe?: SafePlatform }
/** Plattform-Vorlagen: gleiche Seitenverhältnisse, aber je Plattform eigene Bedienelemente → eigene sichere Zonen */
export const FACTORY_FORMATS: FactoryFormat[] = [
  { id: 'tiktok', label: 'TikTok', w: 1080, h: 1920, hint: '9:16', safe: 'tiktok' },
  { id: 'reels', label: 'Instagram Reels', w: 1080, h: 1920, hint: '9:16', safe: 'instagram' },
  { id: 'shorts', label: 'YouTube Shorts', w: 1080, h: 1920, hint: '9:16', safe: 'youtube' },
  { id: '4:5', label: 'Instagram Feed', w: 1080, h: 1350, hint: '4:5' },
  { id: '1:1', label: 'Quadrat', w: 1080, h: 1080, hint: '1:1' },
  { id: '16:9', label: 'YouTube', w: 1920, h: 1080, hint: '16:9' },
];

/** Personen-Mitte im Quellbild (0..1) zur Zeit t (Sekunden ab Clip-Start); null = keine Person gefunden */
export type Center = { t: number; u: number; v: number } | { t: number; u: null; v: null };

/**
 * Verschiebung des Clips (Bildanteile), damit die Stelle (u, v) des Quellbilds möglichst in der Mitte
 * des Zielformats liegt – nur so weit, dass beim „Füllen“ kein schwarzer Rand entsteht.
 */
export function reframeShift(u: number, v: number, srcAspect: number, dstAspect: number): { dx: number; dy: number } {
  let dx = 0, dy = 0;
  if (srcAspect > dstAspect + 1e-6) {
    const fx = dstAspect / srcAspect; // sichtbarer Anteil der Quellbreite
    const lim = (1 / fx - 1) / 2;
    dx = Math.max(-lim, Math.min(lim, -(u - 0.5) / fx));
  } else if (srcAspect < dstAspect - 1e-6) {
    const fy = srcAspect / dstAspect;
    const lim = (1 / fy - 1) / 2;
    dy = Math.max(-lim, Math.min(lim, -(v - 0.5) / fy));
  }
  return { dx: +dx.toFixed(4), dy: +dy.toFixed(4) };
}

/** Lücken (keine Person) mit Nachbarn füllen, dann glätten (gleitender Mittelwert über 3) */
export function smoothCenters(cs: Center[]): { t: number; u: number; v: number }[] {
  const valid = cs.filter((c) => c.u !== null) as { t: number; u: number; v: number }[];
  if (!valid.length) return [];
  let last = valid[0];
  const filled = cs.map((c) => { if (c.u !== null) last = c as typeof last; return { t: c.t, u: last.u, v: last.v }; });
  return filled.map((c, i) => {
    const w = filled.slice(Math.max(0, i - 1), i + 2);
    return { t: c.t, u: w.reduce((a, x) => a + x.u, 0) / w.length, v: w.reduce((a, x) => a + x.v, 0) / w.length };
  });
}

/** Keyframes für den Ausschnitt: nur bei spürbarer Änderung (> 1 % der Bildbreite) ein neuer Punkt */
export function reframeKeys(cs: Center[], srcAspect: number, dstAspect: number, duration: number): Keyframe[] {
  const sm = smoothCenters(cs);
  if (!sm.length) return [];
  const keys: Keyframe[] = [];
  for (const c of sm) {
    if (c.t > duration + 1e-6) break;
    const { dx, dy } = reframeShift(c.u, c.v, srcAspect, dstAspect);
    const k: Keyframe = { t: +c.t.toFixed(3), x: +(0.5 + dx).toFixed(4), y: +(0.5 + dy).toFixed(4), scale: 1, rotation: 0, opacity: 1, ease: 'smooth' };
    const prev = keys[keys.length - 1];
    if (!prev || Math.abs(prev.x - k.x) > 0.01 || Math.abs(prev.y - k.y) > 0.01) keys.push(k);
  }
  return keys;
}

/** Darf der Ausschnitt dieses Clips verschoben werden? (Nur Bild/Video ohne eigene Bewegung, „Füllen“) */
export const canReframe = (c: Clip) => (c.track === 'video' || c.track === 'overlay') && !c.text && !!c.assetId && !c.keyframes?.length && !c.transform && (c.fit ?? 'cover') === 'cover';

export interface VariantOpts { follow: boolean; safeText: boolean }
/**
 * Export-Kopie des Projekts in einem Format. `centers`: Personen-Mitten je Clip, `aspectOf`: Seitenverhältnis der Quelle.
 * Liefert die Kopie und wie viele Clips/Texte angepasst wurden.
 */
export function variantData(d: ProjectData, f: FactoryFormat, opts: VariantOpts, centers: Map<string, Center[]>, aspectOf: (c: Clip) => number | null): { data: ProjectData; reframed: number; texts: number } {
  const out: ProjectData = JSON.parse(JSON.stringify(d));
  out.width = f.w; out.height = f.h;
  const dst = f.w / f.h;
  let reframed = 0, texts = 0;
  if (opts.follow) {
    for (const c of out.clips) {
      if (!canReframe(c)) continue;
      const cs = centers.get(c.id), src = aspectOf(c);
      if (!cs?.length || !src) continue;
      const keys = reframeKeys(cs, src, dst, c.duration);
      if (!keys.length) continue;
      c.keyframes = keys;
      reframed++;
    }
  }
  if (opts.safeText && f.h > f.w) {
    const before = JSON.stringify(out.clips.filter((c) => c.text).map((c) => [c.text!.x, c.text!.y]));
    withSafe(f.safe ?? 'tiktok', () => applyFix(out, 'safezone', { source: () => undefined }));
    const after = out.clips.filter((c) => c.text).map((c) => [c.text!.x, c.text!.y]);
    const b = JSON.parse(before) as number[][];
    texts = after.filter((p, i) => p[0] !== b[i][0] || p[1] !== b[i][1]).length;
  }
  return { data: out, reframed, texts };
}
