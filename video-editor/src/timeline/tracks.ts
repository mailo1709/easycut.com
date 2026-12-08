// Profi-Timeline: echte Spuren je Art (sperren, ausblenden, stumm), Ripple, Roll, Slip, Slide.
// Rein funktional → per Vitest geprüft.
import type { Clip, ProjectData, TrackKind, TrackState } from '../types';
import { clipEnd, maxDuration, packMainTrack, type SourceInfo } from './logic';

const EPS = 0.001;
const MIN = 0.1;
export const laneOf = (c: Clip) => (c.track === 'video' ? 0 : c.lane ?? 0);
export const trackKey = (kind: TrackKind, lane: number) => `${kind}:${lane}`;
export const trackState = (d: ProjectData, kind: TrackKind, lane: number): TrackState => d.tracks?.[trackKey(kind, lane)] ?? {};
export const clipTrackState = (d: ProjectData, c: Clip) => trackState(d, c.track, laneOf(c));
const overlaps = (a: Clip, b: Clip) => a.start < clipEnd(b) - EPS && b.start < clipEnd(a) - EPS;

/** Anzahl Spuren einer Art (mind. 1; Hauptspur immer genau 1) */
export function laneCount(d: ProjectData, kind: TrackKind): number {
  if (kind === 'video') return 1;
  const used = Math.max(0, ...d.clips.filter((c) => c.track === kind).map((c) => laneOf(c) + 1));
  return Math.max(1, used, d.laneCount?.[kind] ?? 1);
}

/** Erste Spur, auf der [s, e) frei ist (ab `from`) */
export function freeLane(d: ProjectData, kind: TrackKind, s: number, e: number, excludeId?: string, from = 0): number {
  if (kind === 'video') return 0;
  for (let l = from; ; l++) {
    const busy = d.clips.some((c) => c.id !== excludeId && c.track === kind && laneOf(c) === l && c.start < e - EPS && s < clipEnd(c) - EPS);
    if (!busy && !trackState(d, kind, l).locked) return l;
  }
}

/** Clips ohne Spur-Nummer bekommen eine freie (ältere Projekte, neue Clips) */
export function ensureLanes(d: ProjectData) {
  const placed: Clip[] = [];
  for (const c of [...d.clips].sort((a, b) => a.start - b.start)) {
    if (c.track === 'video') { if (c.lane) c.lane = 0; continue; }
    if (c.lane === undefined) {
      let l = 0;
      while (placed.some((x) => x.track === c.track && laneOf(x) === l && overlaps(x, c))) l++;
      c.lane = l;
    }
    placed.push(c);
  }
}

/** Überschneidungen in derselben Spur auflösen: der spätere Clip weicht nach oben aus */
export function settleLanes(d: ProjectData, prefer?: string) {
  const order = [...d.clips].sort((a, b) => (a.id === prefer ? -1 : b.id === prefer ? 1 : a.start - b.start));
  const placed: Clip[] = [];
  for (const c of order) {
    if (c.track !== 'video') {
      let l = laneOf(c);
      while (placed.some((x) => x.track === c.track && laneOf(x) === l && overlaps(x, c))) l++;
      c.lane = l;
    }
    placed.push(c);
  }
}

/** Spur-Einstellung ändern */
export function setTrackState(d: ProjectData, kind: TrackKind, lane: number, patch: Partial<TrackState>) {
  const k = trackKey(kind, lane);
  d.tracks = { ...(d.tracks ?? {}), [k]: { ...(d.tracks?.[k] ?? {}), ...patch } };
}

/** Neue leere Spur oben anfügen; liefert ihre Nummer */
export function addLane(d: ProjectData, kind: TrackKind): number {
  if (kind === 'video') return 0;
  const n = laneCount(d, kind);
  d.laneCount = { ...(d.laneCount ?? {}), [kind]: n + 1 };
  return n;
}

/** Leere Spur entfernen (Spuren darüber rutschen nach) */
export function removeLane(d: ProjectData, kind: TrackKind, lane: number): boolean {
  if (kind === 'video' || d.clips.some((c) => c.track === kind && laneOf(c) === lane)) return false;
  const n = laneCount(d, kind);
  for (const c of d.clips) if (c.track === kind && laneOf(c) > lane) c.lane = laneOf(c) - 1;
  const tracks: Record<string, TrackState> = {};
  for (const [k, v] of Object.entries(d.tracks ?? {})) {
    const [kk, ll] = k.split(':');
    const l = Number(ll);
    if (kk !== kind || l < lane) tracks[k] = v;
    else if (l > lane) tracks[trackKey(kind, l - 1)] = v;
  }
  d.tracks = tracks;
  d.laneCount = { ...(d.laneCount ?? {}), [kind]: Math.max(1, n - 1) };
  return true;
}

/** Löschen; bei ripple schließen Clips derselben Spur die Lücke (Hauptspur ist ohnehin magnetisch) */
export function deleteClips(d: ProjectData, ids: string[], ripple: boolean) {
  const gone = d.clips.filter((c) => ids.includes(c.id) && !clipTrackState(d, c).locked);
  const goneIds = new Set(gone.map((c) => c.id));
  d.clips = d.clips.filter((c) => !goneIds.has(c.id));
  if (ripple) {
    for (const g of gone) {
      if (g.track === 'video') continue;
      for (const c of d.clips) if (c.track === g.track && laneOf(c) === laneOf(g) && c.start >= clipEnd(g) - EPS) c.start = Math.max(0, c.start - g.duration);
    }
  }
  packMainTrack(d);
  return gone.length;
}

/** Nachbarn auf der Hauptspur (direkt anliegend) */
export function mainNeighbors(d: ProjectData, id: string) {
  const vids = d.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
  const i = vids.findIndex((c) => c.id === id);
  return { prev: i > 0 ? vids.at(i - 1) : undefined, next: i >= 0 && i < vids.length - 1 ? vids.at(i + 1) : undefined };
}

/**
 * Roll: Schnittpunkt zwischen A (links) und B (rechts) verschieben – A wird länger, B kürzer (oder umgekehrt),
 * die Gesamtlänge bleibt gleich. dt > 0 = Schnitt nach rechts.
 */
export function rollEdit(d: ProjectData, aId: string, bId: string, origA: Clip, origB: Clip, dt: number, infoA: SourceInfo, infoB: SourceInfo): number {
  const a = d.clips.find((c) => c.id === aId), b = d.clips.find((c) => c.id === bId);
  if (!a || !b) return 0;
  const bHas = infoB.kind === 'audio' || infoB.kind === 'video';
  const maxRight = Math.min(maxDuration(origA, infoA) - origA.duration, origB.duration - MIN);
  const maxLeft = Math.min(origA.duration - MIN, bHas ? origB.inPoint / origB.speed : Infinity);
  const t = Math.max(-maxLeft, Math.min(maxRight, dt));
  a.duration = origA.duration + t;
  b.start = origB.start + t;
  b.duration = origB.duration - t;
  if (bHas) b.inPoint = Math.max(0, origB.inPoint + t * origB.speed);
  return t;
}

/** Slip: anderen Ausschnitt der Quelle zeigen – Position und Länge bleiben. dt > 0 = Inhalt rutscht nach rechts (früherer Ausschnitt) */
export function slipClip(d: ProjectData, id: string, orig: Clip, dt: number, info: SourceInfo): number {
  const c = d.clips.find((x) => x.id === id);
  if (!c || !(info.kind === 'audio' || info.kind === 'video') || !info.duration) return 0;
  const maxIn = Math.max(0, info.duration - orig.duration * orig.speed);
  c.inPoint = Math.max(0, Math.min(maxIn, orig.inPoint - dt * orig.speed));
  return (orig.inPoint - c.inPoint) / orig.speed;
}

/**
 * Slide (Hauptspur): Clip zwischen seinen Nachbarn verschieben – der linke Nachbar wird länger/kürzer,
 * der rechte entsprechend kürzer/länger; Inhalt und Länge des Clips bleiben.
 */
export function slideClip(d: ProjectData, id: string, orig: { c: Clip; prev?: Clip; next?: Clip }, dt: number, info: { prev?: SourceInfo; next?: SourceInfo }): number {
  const c = d.clips.find((x) => x.id === id);
  const p = orig.prev && d.clips.find((x) => x.id === orig.prev!.id);
  const n = orig.next && d.clips.find((x) => x.id === orig.next!.id);
  if (!c || !p || !n) return 0;
  const nHas = info.next && (info.next.kind === 'audio' || info.next.kind === 'video');
  const maxRight = Math.min(maxDuration(orig.prev!, info.prev!) - orig.prev!.duration, orig.next!.duration - MIN);
  const maxLeft = Math.min(orig.prev!.duration - MIN, nHas ? orig.next!.inPoint / orig.next!.speed : Infinity);
  const t = Math.max(-maxLeft, Math.min(maxRight, dt));
  p.duration = orig.prev!.duration + t;
  c.start = orig.c.start + t;
  n.start = orig.next!.start + t;
  n.duration = orig.next!.duration - t;
  if (nHas) n.inPoint = Math.max(0, orig.next!.inPoint + t * orig.next!.speed);
  return t;
}

/** Nächster Schnitt- oder Markerpunkt vor/nach t */
export function editPoints(d: ProjectData): number[] {
  const pts = new Set<number>([0]);
  for (const c of d.clips) { pts.add(Math.round(c.start * 1000) / 1000); pts.add(Math.round(clipEnd(c) * 1000) / 1000); }
  for (const m of d.markers ?? []) pts.add(m.t);
  if (d.range?.in !== undefined) pts.add(d.range.in);
  if (d.range?.out !== undefined) pts.add(d.range.out);
  return [...pts].sort((a, b) => a - b);
}
export function nextPoint(d: ProjectData, t: number, dir: 1 | -1): number {
  const pts = editPoints(d);
  if (dir > 0) return pts.find((p) => p > t + 0.01) ?? t;
  return [...pts].reverse().find((p) => p < t - 0.01) ?? 0;
}

// ───────────── Lücken und Ausrichten (CS1) ─────────────

/** Leere Stellen zwischen Clips einer Spur (ab minGap Sekunden). Die Hauptspur ist magnetisch und hat keine. */
export function findGaps(d: ProjectData, kind: TrackKind, lane: number, minGap = 0.05): { start: number; end: number }[] {
  const cs = d.clips.filter((c) => c.track === kind && laneOf(c) === lane).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  let end = 0;
  for (const c of cs) {
    if (c.start - end >= minGap && end > 0) out.push({ start: end, end: c.start });
    end = Math.max(end, clipEnd(c));
  }
  return out;
}

/** Lücke schließen: alle späteren Clips derselben Spur rücken um die Lückenlänge nach vorn */
export function closeGap(d: ProjectData, kind: TrackKind, lane: number, gapStart: number): number {
  const gap = findGaps(d, kind, lane, 0.001).find((g) => Math.abs(g.start - gapStart) < 0.01);
  if (!gap) return 0;
  const len = gap.end - gap.start;
  for (const c of d.clips) if (c.track === kind && laneOf(c) === lane && c.start >= gap.end - EPS) c.start = Math.max(0, +(c.start - len).toFixed(4));
  return len;
}

/**
 * Ausgewählte Clips ausrichten. 'start': alle beginnen gleichzeitig mit dem frühesten.
 * 'chain': nacheinander ohne Lücke (Reihenfolge nach Startzeit). Wenn es Überschneidungen gäbe, bleibt alles unverändert.
 */
export function alignClips(d: ProjectData, ids: string[], mode: 'start' | 'chain'): boolean {
  const sel = d.clips.filter((c) => ids.includes(c.id) && c.track !== 'video').sort((a, b) => a.start - b.start);
  if (sel.length < 2) return false;
  const before = new Map(sel.map((c) => [c.id, c.start]));
  let t = sel[0].start;
  for (const c of sel) {
    if (mode === 'start') c.start = sel[0].start;
    else { c.start = t; t = clipEnd(c); }
  }
  const clash = sel.some((a) => d.clips.some((b) => b !== a && b.track === a.track && laneOf(b) === laneOf(a) && overlaps(a, b)));
  if (clash) { for (const c of sel) c.start = before.get(c.id)!; return false; }
  return true;
}
