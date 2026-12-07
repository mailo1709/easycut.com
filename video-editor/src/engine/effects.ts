import type { TextLoop, KenBurnsPreset, TransitionType, TextAnim } from '../types';

// ───────────── Übergänge (WebGL-Shader, siehe shaders.ts) ─────────────
export const TRANSITIONS: { type: TransitionType; label: string; icon: string }[] = [
  { type: 'crossfade', label: 'Überblendung', icon: '◐' },
  { type: 'fadeblack', label: 'Schwarzblende', icon: '●' },
  { type: 'flashwhite', label: 'Weißblitz', icon: '✦' },
  { type: 'wipeleft', label: 'Wischen ←', icon: '⇠' },
  { type: 'wiperight', label: 'Wischen →', icon: '⇢' },
  { type: 'wipeup', label: 'Wischen ↑', icon: '⇡' },
  { type: 'wipedown', label: 'Wischen ↓', icon: '⇣' },
  { type: 'slideleft', label: 'Slide ←', icon: '⟵' },
  { type: 'slideright', label: 'Slide →', icon: '⟶' },
  { type: 'slideup', label: 'Slide ↑', icon: '⤒' },
  { type: 'slidedown', label: 'Slide ↓', icon: '⤓' },
  { type: 'zoomin', label: 'Zoom rein', icon: '⊕' },
  { type: 'zoomout', label: 'Zoom raus', icon: '⊖' },
  { type: 'glitch', label: 'Glitch', icon: '▚' },
  { type: 'blur', label: 'Unschärfe', icon: '◌' },
  { type: 'circle', label: 'Kreis', icon: '◯' },
  { type: 'pixelate', label: 'Pixel', icon: '▦' },
  { type: 'spin', label: 'Dreh-Zoom', icon: '↻' },
  { type: 'clock', label: 'Uhr', icon: '◴' },
  { type: 'blinds', label: 'Jalousie', icon: '☰' },
  { type: 'checker', label: 'Schachbrett', icon: '▞' },
  { type: 'dissolve', label: 'Auflösen', icon: '░' },
  { type: 'ripple', label: 'Welle', icon: '≋' },
  { type: 'doorway', label: 'Tür', icon: '🚪' },
  { type: 'squeeze', label: 'Quetschen', icon: '⇔' },
  { type: 'filmburn', label: 'Filmbrand', icon: '🔥' },
  { type: 'swirl', label: 'Strudel', icon: '🌀' },
  { type: 'zoomblur', label: 'Zoom-Unschärfe', icon: '◎' },
  { type: 'rgbsplit', label: 'RGB-Split', icon: '▤' },
  { type: 'diamond', label: 'Raute', icon: '◇' },
  { type: 'barn', label: 'Scheunentor', icon: '⫴' },
  { type: 'flashblack', label: 'Schwarzblitz', icon: '◼' },
  // Social-Media-Übergänge mit Bewegungsunschärfe
  { type: 'whipleft', label: 'Wisch-Schwenk ←', icon: '⇇' },
  { type: 'whipright', label: 'Wisch-Schwenk →', icon: '⇉' },
  { type: 'whipup', label: 'Wisch-Schwenk ↑', icon: '⇈' },
  { type: 'whipdown', label: 'Wisch-Schwenk ↓', icon: '⇊' },
  { type: 'zoompunch', label: 'Zoom-Punch', icon: '⊛' },
  { type: 'shake', label: 'Wackeln', icon: '≈' },
  { type: 'spin360', label: '360°-Dreh', icon: '⟳' },
  { type: 'lightleak', label: 'Lichtschein', icon: '☀' },
  { type: 'stretch', label: 'Dehnen', icon: '↔' },
  { type: 'strips', label: 'Streifen', icon: '║' },
  { type: 'flip', label: 'Umdrehen', icon: '⇄' },
];
/** Die beliebtesten Übergänge (oben in der Auswahl) */
export const POPULAR_TRANSITIONS: TransitionType[] = ['whipleft', 'zoompunch', 'crossfade', 'spin360', 'flashwhite', 'shake', 'lightleak', 'glitch', 'strips', 'flip', 'zoomin', 'rgbsplit'];
export const TRANSITION_INDEX: Record<TransitionType, number> = Object.fromEntries(
  TRANSITIONS.map((t, i) => [t.type, i]),
) as any;

// ───────────── Farbfilter ─────────────
export interface FilterParams {
  exposure: number; contrast: number; saturation: number; temperature: number;
  tint: [number, number, number]; fade: number; vignette: number; grain: number; mono: number;
  shadows: [number, number, number]; highlights: [number, number, number];
}
export const NEUTRAL: FilterParams = {
  exposure: 0, contrast: 1, saturation: 1, temperature: 0, tint: [1, 1, 1], fade: 0, vignette: 0, grain: 0, mono: 0,
  shadows: [0, 0, 0], highlights: [0, 0, 0],
};
const P = (p: Partial<FilterParams>): FilterParams => ({ ...NEUTRAL, ...p });

export const FILTERS: { id: string; label: string; params: FilterParams; swatch: string }[] = [
  { id: 'none', label: 'Original', params: NEUTRAL, swatch: '#64748b' },
  { id: 'vivid', label: 'Lebendig', params: P({ contrast: 1.15, saturation: 1.4, exposure: 0.03 }), swatch: '#ef4444' },
  { id: 'warm', label: 'Warm', params: P({ temperature: 0.12, saturation: 1.1, tint: [1.04, 1, 0.94] }), swatch: '#f59e0b' },
  { id: 'cool', label: 'Kühl', params: P({ temperature: -0.12, tint: [0.95, 1, 1.06] }), swatch: '#38bdf8' },
  { id: 'cinematic', label: 'Kino', params: P({ contrast: 1.12, saturation: 0.9, shadows: [-0.04, 0.02, 0.06], highlights: [0.06, 0.02, -0.04], vignette: 0.25 }), swatch: '#0d9488' },
  { id: 'noir', label: 'Noir', params: P({ mono: 1, contrast: 1.35, vignette: 0.45, grain: 0.05 }), swatch: '#e5e7eb' },
  { id: 'vintage', label: 'Vintage', params: P({ mono: 0.5, tint: [1.08, 0.97, 0.82], fade: 0.08, vignette: 0.3, grain: 0.07, contrast: 0.95 }), swatch: '#b45309' },
  { id: 'matte', label: 'Matt', params: P({ fade: 0.12, contrast: 0.88, saturation: 0.85 }), swatch: '#a8a29e' },
  { id: 'horror', label: 'Horror', params: P({ saturation: 0.35, tint: [0.9, 1.04, 0.9], contrast: 1.3, exposure: -0.1, vignette: 0.65, grain: 0.09 }), swatch: '#365314' },
  { id: 'dream', label: 'Traum', params: P({ exposure: 0.08, saturation: 1.1, fade: 0.06, tint: [1.05, 0.97, 1.05], contrast: 0.92 }), swatch: '#f0abfc' },
  { id: 'drama', label: 'Drama', params: P({ contrast: 1.45, saturation: 0.8, vignette: 0.5, exposure: -0.03 }), swatch: '#7f1d1d' },
  { id: 'sunset', label: 'Abendrot', params: P({ temperature: 0.2, tint: [1.1, 0.95, 0.88], saturation: 1.15 }), swatch: '#fb7185' },
  { id: 'night', label: 'Nacht', params: P({ exposure: -0.15, tint: [0.85, 0.95, 1.15], saturation: 0.7, vignette: 0.4 }), swatch: '#1e3a8a' },
  { id: 'teal', label: 'Teal & Orange', params: P({ contrast: 1.15, saturation: 1.1, shadows: [-0.06, 0.03, 0.08], highlights: [0.08, 0.03, -0.06] }), swatch: '#14b8a6' },
  { id: 'golden', label: 'Goldene Stunde', params: P({ temperature: 0.16, tint: [1.08, 1, 0.85], exposure: 0.05, fade: 0.04 }), swatch: '#fbbf24' },
  { id: 'arctic', label: 'Arktis', params: P({ temperature: -0.2, saturation: 0.7, exposure: 0.08, tint: [0.92, 1, 1.1] }), swatch: '#bae6fd' },
  { id: 'retro80', label: '80er', params: P({ tint: [1.1, 0.9, 1.12], saturation: 1.3, contrast: 1.1, fade: 0.06, grain: 0.04 }), swatch: '#e879f9' },
  { id: 'bleach', label: 'Bleach', params: P({ saturation: 0.45, contrast: 1.4, exposure: 0.02 }), swatch: '#9ca3af' },
  { id: 'sepia', label: 'Sepia', params: P({ mono: 1, tint: [1.12, 0.98, 0.78], fade: 0.05 }), swatch: '#a16207' },
  { id: 'mono', label: 'S/W weich', params: P({ mono: 1, contrast: 0.95, fade: 0.06 }), swatch: '#d4d4d8' },
  { id: 'pastel', label: 'Pastell', params: P({ saturation: 0.75, exposure: 0.1, fade: 0.1, tint: [1.04, 1, 1.04] }), swatch: '#fbcfe8' },
  { id: 'moody', label: 'Düster', params: P({ exposure: -0.12, saturation: 0.75, tint: [0.92, 1.02, 0.96], contrast: 1.15, vignette: 0.45 }), swatch: '#14532d' },
  { id: 'cyber', label: 'Cyberpunk', params: P({ tint: [1.05, 0.85, 1.2], saturation: 1.35, contrast: 1.2, shadows: [0, -0.02, 0.08], highlights: [0.08, 0, 0.05] }), swatch: '#a855f7' },
];

/** Filter + Farbkorrektur eines Clips (undefined = nichts zu tun) */
export function clipFilter(c: { filter?: string; filterIntensity?: number; adjust?: { exposure: number; contrast: number; saturation: number; temperature: number } }): FilterParams | undefined {
  const hasF = !!c.filter && c.filter !== 'none';
  if (!hasF && !c.adjust) return undefined;
  const f = hasF ? filterParams(c.filter, c.filterIntensity ?? 1) : NEUTRAL;
  if (!c.adjust) return f;
  const a = c.adjust;
  return { ...f, exposure: f.exposure + a.exposure, contrast: f.contrast * a.contrast, saturation: f.saturation * a.saturation, temperature: f.temperature + a.temperature };
}

export function filterParams(id: string | undefined, intensity = 1): FilterParams {
  const f = FILTERS.find((x) => x.id === id)?.params ?? NEUTRAL;
  if (intensity >= 0.999) return f;
  const m = (a: number, b: number) => a + (b - a) * intensity;
  const m3 = (a: number[], b: number[]) => [m(a[0], b[0]), m(a[1], b[1]), m(a[2], b[2])] as [number, number, number];
  return {
    exposure: m(0, f.exposure), contrast: m(1, f.contrast), saturation: m(1, f.saturation), temperature: m(0, f.temperature),
    tint: m3([1, 1, 1], f.tint), fade: m(0, f.fade), vignette: m(0, f.vignette), grain: m(0, f.grain), mono: m(0, f.mono),
    shadows: m3([0, 0, 0], f.shadows), highlights: m3([0, 0, 0], f.highlights),
  };
}

// ───────────── Ken Burns ─────────────
export const KENBURNS: { id: KenBurnsPreset; label: string }[] = [
  { id: 'none', label: 'Aus' },
  { id: 'zoomin', label: 'Zoom rein' },
  { id: 'zoomout', label: 'Zoom raus' },
  { id: 'panleft', label: 'Schwenk ←' },
  { id: 'panright', label: 'Schwenk →' },
  { id: 'panup', label: 'Schwenk ↑' },
  { id: 'pandown', label: 'Schwenk ↓' },
  { id: 'zoominleft', label: 'Zoom + ←' },
  { id: 'zoominright', label: 'Zoom + →' },
];

/** Zoom/Versatz für Ken-Burns-Fortschritt p (0..1) */
export function kenBurns(preset: KenBurnsPreset | undefined, p: number): { zoom: number; ox: number; oy: number } {
  const e = p; // linear wirkt bei Ken Burns am ruhigsten
  const lerp = (a: number, b: number) => a + (b - a) * e;
  switch (preset) {
    case 'zoomin': return { zoom: lerp(1, 1.25), ox: 0, oy: 0 };
    case 'zoomout': return { zoom: lerp(1.25, 1), ox: 0, oy: 0 };
    case 'panleft': return { zoom: 1.2, ox: lerp(0.07, -0.07), oy: 0 };
    case 'panright': return { zoom: 1.2, ox: lerp(-0.07, 0.07), oy: 0 };
    case 'panup': return { zoom: 1.2, ox: 0, oy: lerp(0.07, -0.07) };
    case 'pandown': return { zoom: 1.2, ox: 0, oy: lerp(-0.07, 0.07) };
    case 'zoominleft': return { zoom: lerp(1.05, 1.3), ox: lerp(0.04, -0.05), oy: 0 };
    case 'zoominright': return { zoom: lerp(1.05, 1.3), ox: lerp(-0.04, 0.05), oy: 0 };
    default: return { zoom: 1, ox: 0, oy: 0 };
  }
}

/** Wackel-Effekt: deterministisches Rauschen (identisch in Vorschau und Export) */
export function shake(intensity: number, t: number): { ox: number; oy: number; zoom: number } {
  if (!intensity) return { ox: 0, oy: 0, zoom: 1 };
  const n = (s: number) => Math.sin(t * s) * 0.5 + Math.sin(t * s * 2.3 + 1.7) * 0.3 + Math.sin(t * s * 5.1 + 0.3) * 0.2;
  const a = 0.025 * intensity;
  return { ox: n(13.7) * a, oy: n(11.3) * a, zoom: 1 + 0.06 * intensity };
}

// ───────────── Text-Animationen ─────────────
export const TEXT_ANIMS: { id: TextAnim; label: string }[] = [
  { id: 'none', label: 'Keine' },
  { id: 'fade', label: 'Blende' },
  { id: 'pop', label: 'Pop' },
  { id: 'slideup', label: 'Von unten' },
  { id: 'slidedown', label: 'Von oben' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'typewriter', label: 'Schreibmaschine' },
  { id: 'blur', label: 'Weich' },
  { id: 'words', label: 'Wort für Wort' },
  { id: 'bounce', label: 'Hüpfen' },
  { id: 'drop', label: 'Fallen' },
  { id: 'spin', label: 'Drehen' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'slideleft', label: 'Von rechts' },
  { id: 'slideright', label: 'Von links' },
  { id: 'rise', label: 'Aufsteigen' },
];

export const TEXT_LOOPS: { id: TextLoop; label: string }[] = [
  { id: 'none', label: 'Keine' },
  { id: 'marquee', label: 'Lauftext' },
  { id: 'pulse', label: 'Pulsieren' },
  { id: 'heartbeat', label: 'Herzschlag' },
  { id: 'wave', label: 'Welle' },
  { id: 'float', label: 'Schweben' },
  { id: 'swing', label: 'Schaukeln' },
  { id: 'shake', label: 'Zittern' },
  { id: 'blink', label: 'Blinken' },
];

export interface AnimState { opacity: number; scale: number; dx: number; dy: number; chars: number /* 0..1 */; rot: number /* Bogenmaß */; words: number /* 0..1 */ }

function animAt(a: TextAnim, p: number): AnimState {
  // p: 0 = unsichtbar, 1 = vollständig da
  const s: AnimState = { opacity: 1, scale: 1, dx: 0, dy: 0, chars: 1, rot: 0, words: 1 };
  const e = 1 - Math.pow(1 - p, 3);
  switch (a) {
    case 'fade': s.opacity = p; break;
    case 'pop': {
      s.opacity = Math.min(1, p * 2.5);
      // Überschwinger
      const c1 = 1.70158, c3 = c1 + 1;
      s.scale = 0.5 + 0.5 * (1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2));
      break;
    }
    case 'slideup': s.opacity = p; s.dy = (1 - e) * 0.06; break;
    case 'slidedown': s.opacity = p; s.dy = -(1 - e) * 0.06; break;
    case 'zoom': s.opacity = p; s.scale = 1.6 - 0.6 * e; break;
    case 'typewriter': s.chars = p; break;
    case 'blur': s.opacity = e; s.scale = 1.12 - 0.12 * e; break;
    case 'words': s.words = p; break;
    case 'bounce': s.opacity = Math.min(1, p * 3); s.scale = 0.3 + 0.7 * bounceOut(p); break;
    case 'drop': s.opacity = Math.min(1, p * 2); s.dy = -(1 - bounceOut(p)) * 0.25; break;
    case 'spin': s.opacity = p; s.rot = (1 - e) * Math.PI * 1.5; s.scale = 0.3 + 0.7 * e; break;
    case 'glitch': { const j = p < 1 ? (hash1(Math.floor(p * 18)) - 0.5) * 0.08 * (1 - p) : 0; s.dx = j; s.opacity = p < 1 && hash1(Math.floor(p * 18) + 3) > 0.7 ? 0.3 : Math.min(1, p * 1.5); break; }
    case 'slideleft': s.opacity = p; s.dx = (1 - e) * 0.25; break;
    case 'slideright': s.opacity = p; s.dx = -(1 - e) * 0.25; break;
    case 'rise': s.opacity = e; s.dy = (1 - e) * 0.25; s.scale = 0.9 + 0.1 * e; break;
  }
  return s;
}

function hash1(n: number) { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }
function bounceOut(x: number) {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

export function textAnimState(animIn: TextAnim, animOut: TextAnim, dur: number, local: number, total: number, loop?: TextLoop, loopSpeed = 1, o: { strength?: number; outDur?: number } = {}): AnimState {
  const d = Math.max(0.05, Math.min(dur, total / 2));
  const dOut = Math.max(0.05, Math.min(o.outDur ?? dur, total / 2));
  let s: AnimState = { opacity: 1, scale: 1, dx: 0, dy: 0, chars: 1, rot: 0, words: 1 };
  if (local < d && animIn !== 'none') s = animAt(animIn, local / d);
  else if (local > total - dOut && animOut !== 'none') s = animAt(animOut, (total - local) / dOut);
  // Stärke: Weg, Drehung und Größenänderung der Ein-/Ausblendung verstärken oder abschwächen
  const k = o.strength ?? 1;
  if (k !== 1) { s.dx *= k; s.dy *= k; s.rot *= k; s.scale = Math.max(0.01, 1 + (s.scale - 1) * k); }
  if (loop && loop !== 'none' && loop !== 'marquee') {
    const t = local * loopSpeed;
    switch (loop) {
      case 'pulse': s.scale *= 1 + 0.06 * Math.sin(t * Math.PI * 2); break;
      case 'heartbeat': { const ph = t % 1; s.scale *= 1 + 0.1 * (Math.exp(-((ph - 0.1) ** 2) * 300) + 0.6 * Math.exp(-((ph - 0.3) ** 2) * 300)); break; }
      case 'wave': s.dy += 0.015 * Math.sin(t * Math.PI * 2); s.rot += 0.04 * Math.sin(t * Math.PI * 2 + 1); break;
      case 'float': s.dy += 0.02 * Math.sin(t * Math.PI); s.dx += 0.008 * Math.sin(t * Math.PI * 0.7); break;
      case 'swing': s.rot += 0.12 * Math.sin(t * Math.PI * 2); break;
      case 'shake': s.dx += (hash1(Math.floor(t * 30)) - 0.5) * 0.012; s.dy += (hash1(Math.floor(t * 30) + 7) - 0.5) * 0.012; break;
      case 'blink': s.opacity *= Math.sin(t * Math.PI * 2) > -0.3 ? 1 : 0.15; break;
    }
  }
  return s;
}

/** Lauftext: waagerechter Versatz in Bildbreiten (1 = eine Bildbreite) */
export function marqueeOffset(local: number, speed: number, textW: number): number {
  // läuft von rechts (+0.5 + halbe Textbreite) nach links (−0.5 − halbe Textbreite), dann von vorn
  const span = 1 + textW;
  const pos = (local * 0.25 * speed) % span;
  return span / 2 - pos;
}

// ───────────── Video-Effekte (Shader, siehe shaders.ts EFFECT-Block) ─────────────
export const EFFECTS: { id: string; label: string; icon: string }[] = [
  { id: 'none', label: 'Keiner', icon: '✕' },
  { id: 'vhs', label: 'VHS', icon: '📼' },
  { id: 'rgbsplit', label: 'RGB-Split', icon: '▤' },
  { id: 'glitch', label: 'Glitch', icon: '▚' },
  { id: 'scanlines', label: 'Scanlines', icon: '☰' },
  { id: 'grain', label: 'Filmkorn', icon: '░' },
  { id: 'vignette', label: 'Vignette', icon: '◉' },
  { id: 'blur', label: 'Weich', icon: '◌' },
  { id: 'pixelate', label: 'Pixel', icon: '▦' },
  { id: 'mirrorx', label: 'Spiegel ↔', icon: '⇋' },
  { id: 'mirrory', label: 'Spiegel ↕', icon: '⇵' },
  { id: 'kaleido', label: 'Kaleidoskop', icon: '❋' },
  { id: 'invert', label: 'Negativ', icon: '◑' },
  { id: 'posterize', label: 'Poster', icon: '▧' },
  { id: 'sketch', label: 'Skizze', icon: '✎' },
  { id: 'emboss', label: 'Relief', icon: '▱' },
  { id: 'zoompulse', label: 'Zoom-Puls', icon: '⊕' },
  { id: 'heartbeat', label: 'Herzschlag', icon: '💓' },
  { id: 'flash', label: 'Blitze', icon: '⚡' },
  { id: 'strobe', label: 'Stroboskop', icon: '✴' },
  { id: 'wave', label: 'Welle', icon: '≋' },
  { id: 'fisheye', label: 'Fischauge', icon: '◕' },
  { id: 'swirl', label: 'Strudel', icon: '🌀' },
  { id: 'rain', label: 'Regen', icon: '🌧' },
  { id: 'snow', label: 'Schnee', icon: '❄' },
  { id: 'lightleak', label: 'Lichtleck', icon: '🌅' },
  { id: 'oldfilm', label: 'Alter Film', icon: '🎞' },
  { id: 'nightvision', label: 'Nachtsicht', icon: '🟢' },
  { id: 'thermal', label: 'Wärmebild', icon: '🌡' },
  { id: 'duotone', label: 'Duoton', icon: '◐' },
  { id: 'halftone', label: 'Raster', icon: '⠿' },
  { id: 'chromatic', label: 'Farbsaum', icon: '◍' },
  { id: 'split3', label: '3-fach', icon: '⫼' },
];
export const EFFECT_INDEX: Record<string, number> = Object.fromEntries(EFFECTS.map((e, i) => [e.id, i]));
