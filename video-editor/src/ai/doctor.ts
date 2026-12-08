// Project Doctor: technische Prüfung eines Projekts vor dem Export (rein rechnerisch, getestet).
// Jede Reparatur ist eine reine Funktion auf den Projektdaten und läuft im Editor über die Vorschau.
import type { Clip, ProjectData } from '../types';

export type Level = 'fehler' | 'warnung' | 'tipp';
export type FixId = 'missing' | 'gaps' | 'slivers' | 'overhang' | 'textsize' | 'safezone' | 'readtime' | 'contrast' | 'overrun' | 'loud';
export interface Issue { id: string; level: Level; title: string; detail: string; fix?: FixId; fixLabel?: string; clips?: string[] }

export interface SourceLite { kind: 'video' | 'image' | 'audio'; duration?: number }
export interface DoctorCtx {
  source: (assetId: string) => SourceLite | undefined;
  missing?: { assetId: string; title: string }[];
  loud?: { lufs: number; peak: number };
}

/** TikTok/Reels-Oberfläche verdeckt diese Bereiche (Anteile vom Bild, 9:16) */
/**
 * Sichere Bereiche im Hochformat je Plattform (Anteil der Bildhöhe/-breite; Richtwerte nach den veröffentlichten
 * Hinweisen der Plattformen, die Oberflächen ändern sich gelegentlich). Außerhalb verdecken Knöpfe/Beschriftung den Text.
 */
export type SafePlatform = 'tiktok' | 'instagram' | 'youtube';
export const SAFE_ZONES: Record<SafePlatform, { label: string; top: number; bottom: number; right: number; left: number; topText: string; rightText: string[]; bottomText: string[] }> = {
  tiktok: { label: 'TikTok', top: 0.08, bottom: 0.8, right: 0.85, left: 0.05, topText: 'Folge ich · Für dich', rightText: ['♥', '💬', '🔖', '↗'], bottomText: ['@deinname', 'Beschreibung #hashtags …', '♫ Originalton'] },
  instagram: { label: 'Instagram Reels', top: 0.14, bottom: 0.65, right: 0.86, left: 0.06, topText: 'Reels · Kamera', rightText: ['♥', '💬', '➤', '⋯'], bottomText: ['@deinname · Folgen', 'Beschreibung …', '♫ Audio · Ort'] },
  youtube: { label: 'YouTube Shorts', top: 0.1, bottom: 0.72, right: 0.84, left: 0.05, topText: 'Shorts · Suche', rightText: ['👍', '👎', '💬', '↗', '⟳'], bottomText: ['@kanal · Abonnieren', 'Titel des Shorts …'] },
};
/** Aktuell gewählte Plattform (live-Bindung; per setSafePlatform umschaltbar) */
export let SAFE = SAFE_ZONES.tiktok;
export function setSafePlatform(p: SafePlatform) { SAFE = SAFE_ZONES[p]; }
/** Kurz mit den Sicherheitsbereichen einer anderen Plattform rechnen (z. B. Export-Kopie für Reels), danach zurück */
export function withSafe<T>(p: SafePlatform, fn: () => T): T { const prev = SAFE; SAFE = SAFE_ZONES[p]; try { return fn(); } finally { SAFE = prev; } }
const MIN_TEXT = { title: 64, subtitle: 44 };
const SLIVER = 0.15;

const end = (c: Clip) => c.start + c.duration;
const isPortrait = (d: ProjectData) => d.height > d.width;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const readTime = (s: string) => Math.max(0.8, words(s) * 0.25 + 0.3);
const mainEnd = (d: ProjectData) => d.clips.filter((c) => c.track === 'video').reduce((m, c) => Math.max(m, end(c)), 0);
const projEnd = (d: ProjectData) => d.clips.reduce((m, c) => Math.max(m, end(c)), 0);

function gapsOf(d: ProjectData): number {
  const v = d.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
  let t = 0, g = 0;
  for (const c of v) { if (c.start - t > 0.05) g += c.start - t; t = Math.max(t, end(c)); }
  return g;
}

/** Clips, die über das Ende ihrer Quelldatei hinaus laufen würden (Standbild/Stille am Ende) */
function overruns(d: ProjectData, ctx: DoctorCtx): Clip[] {
  return d.clips.filter((c) => {
    if (!c.assetId || c.freeze || c.speedCurve || c.track === 'text') return false;
    const s = ctx.source(c.assetId);
    if (!s || s.kind === 'image' || !s.duration) return false;
    return c.inPoint + c.duration * c.speed > s.duration + 0.1;
  });
}

export function checkProject(d: ProjectData, ctx: DoctorCtx): Issue[] {
  const out: Issue[] = [];
  if (!d.clips.length) return [{ id: 'empty', level: 'fehler', title: 'Das Projekt ist leer', detail: 'Füge zuerst Videos oder Bilder hinzu.' }];
  const texts = d.clips.filter((c) => c.text);

  if (ctx.missing?.length) out.push({ id: 'missing', level: 'fehler', title: `${ctx.missing.length} Datei(en) fehlen`, detail: `${ctx.missing.slice(0, 3).map((m) => m.title).join(', ')}${ctx.missing.length > 3 ? ' …' : ''}: diese Clips bleiben im Export schwarz bzw. stumm.`, fix: 'missing', fixLabel: 'Clips ohne Datei entfernen' });

  if (!d.clips.some((c) => c.track === 'video')) out.push({ id: 'nomain', level: 'warnung', title: 'Keine Clips auf der Hauptspur', detail: 'Ohne Video/Bild auf der Hauptspur ist der Hintergrund schwarz.' });

  const g = gapsOf(d);
  if (g > 0.2) out.push({ id: 'gaps', level: 'warnung', title: `${g.toFixed(1)} s schwarze Lücke`, detail: 'Zwischen Clips der Hauptspur ist nichts – dort wird das Bild schwarz.', fix: 'gaps', fixLabel: 'Lücken schließen' });

  const sl = d.clips.filter((c) => c.duration < SLIVER && !c.text);
  if (sl.length) out.push({ id: 'slivers', level: 'warnung', title: `${sl.length} winzige Clip-Reste`, detail: `Kürzer als ${SLIVER} s – meist aus Versehen beim Teilen entstanden und als Flackern sichtbar.`, fix: 'slivers', fixLabel: 'Reste entfernen', clips: sl.map((c) => c.id) });

  const ov = overruns(d, ctx);
  if (ov.length) out.push({ id: 'overrun', level: 'fehler', title: `${ov.length} Clip(s) länger als ihre Datei`, detail: 'Am Ende stünde ein Standbild bzw. Stille. Die Clips werden auf die Länge der Datei gekürzt.', fix: 'overrun', fixLabel: 'Auf Dateilänge kürzen', clips: ov.map((c) => c.id) });

  const me = mainEnd(d);
  const oh = d.clips.filter((c) => (c.track === 'music' || c.track === 'sfx' || c.track === 'voice') && me > 0 && end(c) > me + 0.5);
  if (oh.length) out.push({ id: 'overhang', level: 'tipp', title: 'Ton läuft nach dem Bild weiter', detail: `${oh.length} Ton-Clip(s) enden erst nach dem letzten Bild – im Export bleibt das Bild dann schwarz.`, fix: 'overhang', fixLabel: 'Am Videoende ausblenden', clips: oh.map((c) => c.id) });

  const small = texts.filter((c) => c.text!.size < MIN_TEXT[c.text!.kind]);
  if (small.length) out.push({ id: 'textsize', level: 'warnung', title: `${small.length} Text(e) zu klein fürs Handy`, detail: 'Auf dem Handy-Bildschirm kaum lesbar.', fix: 'textsize', fixLabel: 'Größer machen', clips: small.map((c) => c.id) });

  if (isPortrait(d)) {
    const un = texts.filter((c) => { const t = c.text!; return t.y > SAFE.bottom || t.y < SAFE.top || t.x > SAFE.right || t.x < SAFE.left; });
    if (un.length) out.push({ id: 'safezone', level: 'warnung', title: `${un.length} Text(e) unter der ${SAFE.label}-Oberfläche`, detail: 'Unten (Beschreibung), rechts (Like/Kommentar-Knöpfe) und ganz oben verdeckt die App deinen Text.', fix: 'safezone', fixLabel: 'In den sicheren Bereich schieben', clips: un.map((c) => c.id) });
  }

  const fast = texts.filter((c) => !c.autoSub && !c.text!.words && c.duration < readTime(c.text!.content) - 0.05);
  if (fast.length) out.push({ id: 'readtime', level: 'warnung', title: `${fast.length} Text(e) zu kurz zum Lesen`, detail: 'Faustregel: 0,25 s pro Wort plus 0,3 s, mindestens 0,8 s.', fix: 'readtime', fixLabel: 'Länger einblenden', clips: fast.map((c) => c.id) });

  const flat = texts.filter((c) => { const t = c.text!; return !t.box && t.outlineWidth < 2 && t.shadowBlur < 6; });
  if (flat.length) out.push({ id: 'contrast', level: 'tipp', title: `${flat.length} Text(e) ohne Rand oder Schatten`, detail: 'Auf hellen oder unruhigen Stellen im Video schlecht lesbar.', fix: 'contrast', fixLabel: 'Rand + Schatten hinzufügen', clips: flat.map((c) => c.id) });

  if (ctx.loud && Number.isFinite(ctx.loud.lufs)) {
    const { lufs, peak } = ctx.loud;
    if (peak > -0.5) out.push({ id: 'clip', level: 'fehler', title: 'Ton übersteuert', detail: `Spitzenpegel ${peak.toFixed(1)} dBFS – auf dem Handy klingt das verzerrt.`, fix: 'loud', fixLabel: 'Auf −14 LUFS angleichen' });
    else if (Math.abs(lufs + 14) > 3) out.push({ id: 'loud', level: 'warnung', title: `Lautstärke ${lufs.toFixed(0)} LUFS`, detail: lufs < -14 ? 'Leiser als die meisten TikToks (−14 LUFS).' : 'Lauter als üblich.', fix: 'loud', fixLabel: 'Auf −14 LUFS angleichen' });
  }

  const len = projEnd(d);
  if (len > 600) out.push({ id: 'long', level: 'warnung', title: 'Länger als 10 Minuten', detail: 'Länger als TikTok in der App erlaubt.' });
  else if (len > 90) out.push({ id: 'reels', level: 'tipp', title: `${Math.round(len)} s lang`, detail: 'Instagram Reels und YouTube Shorts kürzen auf 90 s bzw. 3 min; TikTok geht bis 10 min.' });
  else if (len < 3) out.push({ id: 'short', level: 'tipp', title: 'Sehr kurz', detail: 'Unter 3 Sekunden – Plattformen zeigen solche Clips oft nur als Schleife.' });

  if (Math.max(d.width, d.height) > 3840) out.push({ id: 'res', level: 'warnung', title: 'Auflösung über 4K', detail: 'Wird beim Export auf 4K begrenzt; TikTok zeigt höchstens 1080 × 1920.' });
  if (d.width % 2 || d.height % 2) out.push({ id: 'odd', level: 'warnung', title: 'Ungerade Bildgröße', detail: `${d.width} × ${d.height}: Viele Video-Encoder brauchen gerade Werte.` });

  const order: Record<Level, number> = { fehler: 0, warnung: 1, tipp: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/** Punktzahl 0–100 für die Anzeige */
export function score(issues: Issue[]): number {
  return Math.max(0, 100 - issues.reduce((s, i) => s + (i.level === 'fehler' ? 20 : i.level === 'warnung' ? 8 : 2), 0));
}

function pack(d: ProjectData) {
  const v = d.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start);
  let t = v.length ? Math.min(v[0].start, 0) : 0;
  for (const c of v) { c.start = +t.toFixed(3); t += c.duration; }
}

/** Reparatur anwenden (verändert `d`). Lautheit wird im Editor gemessen und nicht hier repariert. */
export function applyFix(d: ProjectData, fix: FixId, ctx: DoctorCtx): void {
  const ids = (issueClips: (c: Clip) => boolean) => d.clips.filter(issueClips);
  switch (fix) {
    case 'missing': { const m = new Set((ctx.missing ?? []).map((x) => x.assetId)); d.clips = d.clips.filter((c) => !c.assetId || !m.has(c.assetId)); break; }
    case 'gaps': pack(d); break;
    case 'slivers': d.clips = d.clips.filter((c) => c.text || c.duration >= SLIVER); pack(d); break;
    case 'overrun': for (const c of overruns(d, ctx)) { const s = ctx.source(c.assetId!)!; c.duration = Math.max(0.1, +((s.duration! - c.inPoint) / c.speed).toFixed(3)); c.fadeOut = Math.min(c.fadeOut, c.duration / 2); } if (d.clips.some((c) => c.track === 'video')) pack(d); break;
    case 'overhang': { const me = mainEnd(d); for (const c of ids((c) => (c.track === 'music' || c.track === 'sfx' || c.track === 'voice') && end(c) > me + 0.5)) { if (c.start >= me - 0.1) { d.clips = d.clips.filter((x) => x !== c); continue; } c.duration = +(me - c.start).toFixed(3); c.fadeOut = Math.min(Math.max(c.fadeOut, 0.5), c.duration / 2); } break; }
    case 'textsize': for (const c of ids((c) => !!c.text && c.text.size < MIN_TEXT[c.text.kind])) c.text!.size = MIN_TEXT[c.text!.kind] + 8; break;
    case 'safezone': for (const c of ids((c) => !!c.text)) { const t = c.text!; t.y = Math.min(SAFE.bottom - 0.08, Math.max(SAFE.top + 0.04, t.y)); t.x = Math.min(SAFE.right - 0.1, Math.max(SAFE.left + 0.1, t.x)); } break;
    case 'readtime': for (const c of ids((c) => !!c.text && !c.autoSub && !c.text.words && c.duration < readTime(c.text.content) - 0.05)) c.duration = +readTime(c.text!.content).toFixed(3); break;
    case 'contrast': for (const c of ids((c) => !!c.text && !c.text.box && c.text.outlineWidth < 2 && c.text.shadowBlur < 6)) { c.text!.outlineWidth = 4; c.text!.outlineColor = c.text!.color.toLowerCase() === '#000000' ? '#ffffff' : '#000000'; c.text!.shadowBlur = 10; } break;
    case 'loud': break;
  }
}
