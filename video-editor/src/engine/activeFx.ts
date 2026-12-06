// Welche Effekte sind an einem Clip aktiv? Anzeigen, vorübergehend ausschalten (Bypass), ganz entfernen.
// Rein funktional – Vorschau, Export und Ton nutzen effectiveClip/effectiveData.
import type { Clip, ProjectData } from '../types';

export interface FxDef {
  id: string;
  label: string;
  icon: string;
  /** Werkzeug, das diesen Effekt einstellt (zum Öffnen) */
  tool?: string;
  has: (c: Clip) => boolean;
  /** Kurzbeschreibung des Werts, z. B. „Noir · 70 %“ */
  info?: (c: Clip) => string;
  /** Felder, die beim Ausschalten ignoriert und beim Entfernen gelöscht werden */
  keys: (keyof Clip)[];
  /** Darf vorübergehend ausgeschaltet werden? (Tempo verändert die Länge – nur entfernen) */
  bypassable: boolean;
}

const pct = (v?: number) => (v === undefined ? '' : ` · ${Math.round(v * 100)} %`);

export const FX_DEFS: FxDef[] = [
  { id: 'filter', label: 'Filter', icon: '🎨', tool: 'clip-filter', keys: ['filter', 'filterIntensity'], bypassable: true, has: (c) => !!c.filter && c.filter !== 'none', info: (c) => `${c.filter}${pct(c.filterIntensity)}` },
  { id: 'look', label: 'Look (LUT)', icon: '🎞', tool: 'clip-filter', keys: ['lut', 'lutIntensity', 'lut2', 'lut2Intensity'], bypassable: true, has: (c) => !!c.lut || !!c.lut2, info: (c) => `${c.lut ?? ''}${c.lut2 ? ' + ' + c.lut2 : ''}${pct(c.lutIntensity)}` },
  { id: 'adjust', label: 'Farbkorrektur', icon: '☀️', tool: 'clip-color', keys: ['adjust'], bypassable: true, has: (c) => !!c.adjust && (Math.abs(c.adjust.exposure) > 1e-3 || Math.abs(c.adjust.contrast - 1) > 1e-3 || Math.abs(c.adjust.saturation - 1) > 1e-3 || Math.abs(c.adjust.temperature) > 1e-3) },
  { id: 'grade', label: 'Farbseite (Räder, Kurven)', icon: '🌈', tool: 'clip-color', keys: ['grade'], bypassable: true, has: (c) => !!c.grade },
  { id: 'effect', label: 'Effekt', icon: '✨', tool: 'clip-effect', keys: ['effect', 'effectIntensity', 'effectSpeed'], bypassable: true, has: (c) => !!c.effect && c.effect !== 'none', info: (c) => `${c.effect}${pct(c.effectIntensity)}` },
  { id: 'transition', label: 'Übergang', icon: '⧓', tool: 'clip-transition', keys: ['transitionIn'], bypassable: true, has: (c) => !!c.transitionIn && c.transitionIn.duration > 0, info: (c) => `${c.transitionIn!.type} · ${c.transitionIn!.duration.toFixed(1)} s` },
  { id: 'motion', label: 'Animation / Keyframes', icon: '◆', tool: 'clip-motion', keys: ['keyframes', 'motionBlur'], bypassable: true, has: (c) => (c.keyframes?.length ?? 0) > 0, info: (c) => `${c.keyframes!.length} Punkte${c.motionBlur ? ' · Unschärfe' : ''}` },
  { id: 'kenburns', label: 'Kamerafahrt', icon: '🎥', tool: 'clip-motion', keys: ['kenBurns'], bypassable: true, has: (c) => !!c.kenBurns && c.kenBurns !== 'none', info: (c) => String(c.kenBurns) },
  { id: 'shake', label: 'Wackeln', icon: '📳', tool: 'clip-motion', keys: ['shake'], bypassable: true, has: (c) => (c.shake ?? 0) > 0, info: (c) => pct(c.shake).slice(3) },
  { id: 'mask', label: 'Maske', icon: '⬭', tool: 'clip-mask', keys: ['mask'], bypassable: true, has: (c) => !!c.mask && c.mask.shape !== 'none', info: (c) => c.mask!.shape },
  { id: 'chroma', label: 'Green Screen', icon: '🟩', tool: 'clip-chroma', keys: ['chroma'], bypassable: true, has: (c) => !!c.chroma },
  { id: 'cutout', label: 'Person freigestellt', icon: '🧍', tool: 'clip-ai', keys: ['cutout'], bypassable: true, has: (c) => !!c.cutout },
  { id: 'blend', label: 'Mischmodus', icon: '◐', tool: 'clip-overlay', keys: ['blend'], bypassable: true, has: (c) => !!c.blend && c.blend !== 'normal', info: (c) => String(c.blend) },
  { id: 'audiofx', label: 'Ton-Effekte (EQ, Hall …)', icon: '🎛', tool: 'clip-audiofx', keys: ['audioFx'], bypassable: true, has: (c) => !!c.audioFx && Object.keys(c.audioFx).length > 0 },
  { id: 'voicefx', label: 'Stimm-Effekt', icon: '🎙', tool: 'clip-voice', keys: ['voiceFx'], bypassable: true, has: (c) => !!c.voiceFx && c.voiceFx !== 'none', info: (c) => String(c.voiceFx) },
  { id: 'volkeys', label: 'Lautstärke-Verlauf', icon: '📈', tool: 'clip-volume', keys: ['volumeKeys'], bypassable: true, has: (c) => (c.volumeKeys?.length ?? 0) > 0 },
  { id: 'speed', label: 'Tempo', icon: '⏩', tool: 'clip-speed', keys: ['speed', 'speedCurve', 'speedPts', 'reverse'], bypassable: false, has: (c) => c.speed !== 1 || !!c.speedCurve || !!c.reverse, info: (c) => `${c.reverse ? 'rückwärts · ' : ''}${c.speedCurve ? 'Kurve' : c.speed + '×'}` },
];

/** Aktive Effekte eines Clips (inkl. ausgeschalteter) */
export function activeFx(c: Clip): { def: FxDef; on: boolean }[] {
  const off = new Set(c.bypass ?? []);
  return FX_DEFS.filter((d) => d.has(c)).map((def) => ({ def, on: !off.has(def.id) }));
}

/** Anzahl wirklich wirkender Effekte (für das fx-Abzeichen) */
export const fxCount = (c: Clip) => activeFx(c).filter((x) => x.on).length;

const DEFAULTS: Partial<Record<keyof Clip, unknown>> = { speed: 1 };

/** Clip so, wie er wirkt: ausgeschaltete Effekte weggelassen. Ohne Bypass: derselbe Clip (keine Kopie). */
export function effectiveClip(c: Clip): Clip {
  if (!c.bypass?.length) return c;
  const out: Record<string, unknown> = { ...c };
  for (const id of c.bypass) {
    const def = FX_DEFS.find((d) => d.id === id);
    if (!def?.bypassable) continue;
    for (const k of def.keys) { if (k in DEFAULTS) out[k] = DEFAULTS[k]; else delete out[k]; }
  }
  return out as unknown as Clip;
}

const cache = new WeakMap<Clip[], Clip[]>();
/** Projekt so, wie es wirkt (zwischengespeichert pro Clip-Liste) */
export function effectiveData(d: ProjectData): ProjectData {
  if (!d.clips.some((c) => c.bypass?.length)) return d;
  let clips = cache.get(d.clips);
  if (!clips) { clips = d.clips.map(effectiveClip); cache.set(d.clips, clips); }
  return { ...d, clips };
}

/** Effekt ein-/ausschalten (verändert den Clip direkt – für commit()) */
export function toggleFx(c: Clip, id: string): void {
  const s = new Set(c.bypass ?? []);
  if (s.has(id)) s.delete(id); else s.add(id);
  c.bypass = s.size ? [...s] : undefined;
  if (!c.bypass) delete c.bypass;
}

/** Effekt ganz entfernen */
export function removeFx(c: Clip, id: string): void {
  const def = FX_DEFS.find((d) => d.id === id);
  if (!def) return;
  const rec = c as unknown as Record<string, unknown>;
  for (const k of def.keys) { if (k in DEFAULTS) rec[k] = DEFAULTS[k]; else delete rec[k]; }
  toggleOff(c, id);
}
function toggleOff(c: Clip, id: string) {
  if (!c.bypass) return;
  c.bypass = c.bypass.filter((x) => x !== id);
  if (!c.bypass.length) delete c.bypass;
}
