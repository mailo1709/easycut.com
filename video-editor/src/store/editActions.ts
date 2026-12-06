// Editor-Aktionen aus Phase 2: Kopieren/Einfügen, Standbild, Gruppen, Ebenen, Einzelbild-Export
import type { Clip } from '../types';
import { uid } from '../types';
import { useProject } from './projectStore';
import { toast } from './uiStore';
import { packMainTrack, splitClip, clipEnd } from '../timeline/logic';
import { laneOf, freeLane, laneCount } from '../timeline/tracks';
import { srcTimeFor } from '../engine/resolve';
import { Renderer } from '../engine/renderer';
import { loadAssets } from '../engine/assets';
import { ensureFont } from '../engine/text';

const CLIP_KEY = 'seacut.clipboard';
let clipboard: Clip[] = [];
try { clipboard = JSON.parse(localStorage.getItem(CLIP_KEY) || '[]'); } catch { /* leer */ }

const sel = () => { const st = useProject.getState(); return st.project?.data.clips.find((c) => c.id === st.selectedId); };
const groupOf = (c: Clip, all: Clip[]) => (c.group ? all.filter((x) => x.group === c.group) : [c]);

export function hasClipboard() { return clipboard.length > 0; }

/** Ausgewählten Clip (bzw. seine ganze Gruppe) kopieren */
export function copySelected() {
  const st = useProject.getState();
  const c = sel();
  if (!c || !st.project) return;
  const all = st.project.data.clips;
  const ids = new Set([...st.selectedIds, c.id]);
  const picked = all.filter((x) => ids.has(x.id)).flatMap((x) => groupOf(x, all));
  clipboard = JSON.parse(JSON.stringify([...new Map(picked.map((x) => [x.id, x])).values()]));
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(clipboard)); } catch { /* voll */ }
  toast(clipboard.length > 1 ? `${clipboard.length} Clips kopiert` : 'Clip kopiert', 'ok');
}

/** Am Abspielkopf einfügen (Hauptspur: an der Schnittstelle einreihen) – geht auch projektübergreifend */
export function pasteAtPlayhead() {
  const st = useProject.getState();
  if (!st.project) return;
  if (!clipboard.length) { toast('Nichts zum Einfügen – erst einen Clip kopieren'); return; }
  const t = st.time;
  const first = Math.min(...clipboard.map((c) => c.start));
  const group = clipboard.length > 1 ? uid() : undefined;
  const copies: Clip[] = clipboard.map((c) => ({ ...JSON.parse(JSON.stringify(c)), id: uid(), start: t + (c.start - first), group: group ?? undefined }));
  st.commit((d) => {
    const mains = copies.filter((c) => c.track === 'video');
    if (mains.length) {
      const total = mains.reduce((a, c) => a + c.duration, 0);
      // Clip unter dem Abspielkopf teilen, damit genau dort eingefügt wird
      const under = d.clips.find((c) => c.track === 'video' && t > c.start + 0.05 && t < clipEnd(c) - 0.05);
      if (under) splitClip(d, under.id, t, uid());
      for (const x of d.clips) if (x.track === 'video' && x.start >= t - 0.001) x.start += total;
    }
    d.clips.push(...copies);
    if (mains.length) packMainTrack(d);
  });
  st.select(copies[0].id);
  toast('Eingefügt', 'ok');
}

/** Standbild: Bild am Abspielkopf „einfrieren“ und 3 s lang zeigen (auf der Hauptspur eingeschoben) */
export function freezeFrame(c: Clip, seconds = 3) {
  const st = useProject.getState();
  if (!st.project) return;
  const t = st.time;
  if (t < c.start || t > clipEnd(c)) { toast('Abspielkopf über den Clip stellen'); return; }
  const src = srcTimeFor(c, Math.min(t, clipEnd(c) - 0.04));
  const freeze: Clip = {
    ...JSON.parse(JSON.stringify(c)), id: uid(), start: t, duration: seconds, inPoint: src, freeze: true,
    speed: 1, speedCurve: 'none', speedPts: undefined, motionBlur: undefined, reverse: false, keyframes: undefined, transitionIn: undefined, fadeIn: 0, fadeOut: 0, volume: 0, group: undefined,
  };
  st.commit((d) => {
    if (c.track === 'video') {
      if (t > c.start + 0.05 && t < clipEnd(c) - 0.05) splitClip(d, c.id, t, uid());
      for (const x of d.clips) if (x.track === 'video' && x.start >= t - 0.001) x.start += seconds;
      d.clips.push(freeze);
      packMainTrack(d);
    } else d.clips.push(freeze);
  });
  st.select(freeze.id);
  toast(`Standbild (${seconds} s) eingefügt`, 'ok');
}

/** Mehrere ausgewählte Clips zu einer Gruppe verbinden (oder Gruppe auflösen, wenn alle schon eine teilen) */
export function groupSelection(ids: string[]) {
  const st = useProject.getState();
  if (!st.project || ids.length < 2) return;
  const cs = st.project.data.clips.filter((c) => ids.includes(c.id));
  const same = cs.every((c) => c.group && c.group === cs[0].group);
  const g = uid();
  st.commit((d) => { for (const x of d.clips) if (ids.includes(x.id)) { if (same) delete x.group; else x.group = g; } });
  toast(same ? 'Gruppe aufgelöst' : `${ids.length} Clips gruppiert`, 'ok');
}

/** Gruppieren: ausgewählten Clip mit allen Clips anderer Spuren (außer Hauptspur und Musik) verbinden, die ihn zeitlich überlappen */
export function toggleGroup(c: Clip) {
  const st = useProject.getState();
  if (!st.project) return;
  if (c.group) {
    const g = c.group;
    st.commit((d) => { for (const x of d.clips) if (x.group === g) delete x.group; });
    toast('Gruppe aufgelöst', 'ok');
    return;
  }
  const g = uid();
  const members = st.project.data.clips.filter((x) => x.id === c.id || (x.track !== 'video' && x.track !== 'music' && c.track !== x.track && x.start < clipEnd(c) && clipEnd(x) > c.start && !x.group));
  if (members.length < 2) { toast('Keine überlappenden Clips zum Gruppieren (Texte, Overlays, Sounds über diesem Clip)'); return; }
  const ids = new Set(members.map((m) => m.id));
  st.commit((d) => { for (const x of d.clips) if (ids.has(x.id)) x.group = g; });
  toast(`${members.length} Clips gruppiert – sie bewegen sich jetzt gemeinsam`, 'ok');
}

/** Ebenen-Reihenfolge (Overlays/Texte): höhere Spur = weiter vorne */
export function moveLayer(c: Clip, dir: 'front' | 'back') {
  let msg = '';
  useProject.getState().commit((d) => {
    const x = d.clips.find((y) => y.id === c.id);
    if (!x) return;
    const cur = laneOf(x), end = clipEnd(x);
    if (dir === 'front') {
      const l = freeLane(d, x.track, x.start, end, x.id, laneCount(d, x.track));
      x.lane = l; msg = `Nach vorne (Spur ${l + 1})`;
    } else {
      let l = 0;
      while (l < cur && freeLane(d, x.track, x.start, end, x.id, l) !== l) l++;
      if (l < cur) { x.lane = l; msg = `Nach hinten (Spur ${l + 1})`; } else msg = 'Darunter ist kein Platz frei';
    }
  });
  toast(msg, 'ok');
}

/** Drehen in 90°-Schritten */
export function rotate90(c: Clip) {
  useProject.getState().commit((d) => {
    const x = d.clips.find((y) => y.id === c.id);
    if (!x) return;
    const tr = x.transform ?? { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };
    x.transform = { ...tr, rotation: (((Math.round(tr.rotation / 90) * 90 + 90) % 360) + 360) % 360 };
    if (x.keyframes?.length) x.keyframes = x.keyframes.map((k) => ({ ...k, rotation: k.rotation + 90 }));
  });
}

/** Aktuelles Bild in voller Projektauflösung als PNG */
export async function exportFrame(): Promise<File> {
  const st = useProject.getState();
  const p = st.project;
  if (!p) throw new Error('Kein Projekt');
  const d = p.data;
  await loadAssets(d.clips.flatMap((c) => [c.assetId, c.transitionIn?.mask]));
  await Promise.all([...new Set(d.clips.filter((c) => c.text).map((c) => c.text!.font))].map(ensureFont));
  const canvas = document.createElement('canvas');
  const r = new Renderer(canvas, d.width, d.height, true);
  r.originals = true;
  try {
    await r.prepareExact(d, st.time);
    r.render(d, st.time);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden'))), 'image/png'));
    const safe = p.name.replace(/[^\wäöüÄÖÜß -]+/g, '').trim() || 'bild';
    return new File([blob], `${safe} ${st.time.toFixed(1)}s.png`, { type: 'image/png' });
  } finally { r.destroy(); }
}
