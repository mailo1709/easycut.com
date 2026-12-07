// Text-Vorlagen als Datei (.easycut-text.json): exportieren, prüfen und importieren – nur Stilwerte, kein Code
import type { TextStyle } from '../types';

export const TEXT_FILE_KIND = 'easycut-text';

/** Diese Felder dürfen aus einer Datei übernommen werden (keine Wort-Zeitstempel) */
const NUM: (keyof TextStyle)[] = ['size', 'x', 'y', 'maxWidth', 'outlineWidth', 'shadowBlur', 'shadowOffset', 'animDuration', 'loopSpeed', 'letterSpacing', 'lineHeight', 'animStrength', 'animOutDuration'];
const STR: (keyof TextStyle)[] = ['content', 'font', 'color', 'outlineColor', 'shadowColor', 'boxColor', 'highlightColor', 'decoColor'];
const BOOL: (keyof TextStyle)[] = ['bold', 'italic', 'box', 'uppercase'];
const ENUM: Partial<Record<keyof TextStyle, string[]>> = {
  align: ['left', 'center', 'right'], kind: ['title', 'subtitle'], deco: ['none', 'bar', 'underline', 'callout', 'arrow'], arrowDir: ['left', 'right', 'up', 'down'],
};
const RANGE: Partial<Record<keyof TextStyle, [number, number]>> = {
  size: [8, 400], x: [-0.5, 1.5], y: [-0.5, 1.5], maxWidth: [0.05, 1.5], outlineWidth: [0, 40], shadowBlur: [0, 200], shadowOffset: [0, 100],
  animDuration: [0.05, 5], loopSpeed: [0.05, 10], letterSpacing: [-40, 200], lineHeight: [0.5, 4], animStrength: [0, 5], animOutDuration: [0.05, 5],
};
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|transparent)$/i;

export function textToFile(name: string, style: Partial<TextStyle>): string {
  const { words: _w, ...rest } = style as TextStyle;
  return JSON.stringify({ kind: TEXT_FILE_KIND, version: 1, name, style: rest }, null, 2);
}

/** Datei prüfen: unbekannte Felder und falsche Werte fallen weg. Wirft bei falschem Dateityp. */
export function parseTextFile(json: string): { name: string; style: Partial<TextStyle> } {
  let o: any;
  try { o = JSON.parse(json); } catch { throw new Error('Keine gültige Vorlagen-Datei'); }
  if (!o || o.kind !== TEXT_FILE_KIND || typeof o.style !== 'object') throw new Error('Das ist keine easyCut-Text-Vorlage');
  const src = o.style, out: Partial<TextStyle> = {};
  for (const k of NUM) if (typeof src[k] === 'number' && isFinite(src[k])) { const r = RANGE[k]; (out as any)[k] = r ? Math.max(r[0], Math.min(r[1], src[k])) : src[k]; }
  for (const k of STR) if (typeof src[k] === 'string' && src[k].length <= 2000) {
    if (k !== 'content' && k !== 'font' && !COLOR.test(src[k].trim())) continue;
    (out as any)[k] = src[k];
  }
  for (const k of BOOL) if (typeof src[k] === 'boolean') (out as any)[k] = src[k];
  for (const [k, allowed] of Object.entries(ENUM)) if (allowed!.includes(src[k])) (out as any)[k] = src[k];
  for (const k of ['animIn', 'animOut', 'loop'] as const) if (typeof src[k] === 'string' && /^[a-z]{2,20}$/.test(src[k])) (out as any)[k] = src[k];
  const g = src.gradient;
  if (g && typeof g === 'object' && COLOR.test(String(g.from)) && COLOR.test(String(g.to))) out.gradient = { on: !!g.on, from: g.from, to: g.to, angle: Math.max(-360, Math.min(360, +g.angle || 0)) };
  const gl = src.glow;
  if (gl && typeof gl === 'object' && COLOR.test(String(gl.color))) out.glow = { color: gl.color, size: Math.max(0, Math.min(200, +gl.size || 0)) };
  return { name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : 'Importierte Vorlage', style: out };
}
