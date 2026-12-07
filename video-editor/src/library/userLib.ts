// „Meine Sachen“: speichern, umbenennen, löschen und anwenden (mit Rückgängig)
import { db, type UserItemRow } from '../db/db';
import { uid, type Clip } from '../types';
import { useProject, createProject } from '../store/projectStore';
import { toast } from '../store/uiStore';
import { insertMain, packMainTrack } from '../timeline/logic';
import { settleLanes } from '../timeline/tracks';
import { animationFromClip, keyframesFor, presetFromClip, applyPresetTo, sequenceFrom, instantiate, type Animation, type Preset, type Sequence } from './userLibCore';

export type { UserItemRow };

const selectedClips = (fallback?: Clip): Clip[] => {
  const st = useProject.getState();
  const d = st.project?.data;
  if (!d) return [];
  const ids = st.selectedIds.length ? st.selectedIds : fallback ? [fallback.id] : st.selectedId ? [st.selectedId] : [];
  return d.clips.filter((c) => ids.includes(c.id));
};

async function save(kind: UserItemRow['kind'], name: string, data: unknown) {
  const row: UserItemRow = { id: uid(), kind, name: name.trim() || 'Ohne Namen', createdAt: Date.now(), data };
  await db.userItems.put(row);
  return row;
}
export const renameItem = (id: string, name: string) => db.userItems.update(id, { name: name.trim() || 'Ohne Namen' });
export const deleteItem = (id: string) => db.userItems.delete(id);

// ── Animationen ──
export async function saveAnimation(c: Clip, name: string, mode: Animation['mode']) {
  const a = animationFromClip(c, mode);
  if (!a) { toast('Setze zuerst mindestens 2 Keyframes (Clip → ◆ Keyframes)', 'error'); return null; }
  const r = await save('animation', name, a);
  toast(`Animation „${r.name}“ gespeichert`, 'ok');
  return r;
}
/** Fertige Animation (z. B. aus dem Baukasten) speichern */
export async function saveAnimationData(a: Animation, name: string) {
  const r = await save('animation', name, a);
  toast(`Animation „${r.name}“ gespeichert`, 'ok');
  return r;
}
/** Animation auf die ausgewählten Clips (oder den angegebenen) legen */
export function applyAnimation(a: Animation, target?: Clip, label = 'Animation') {
  const clips = selectedClips(target).filter((c) => c.track !== 'voice' && c.track !== 'music' && c.track !== 'sfx' && c.track !== 'adjust');
  if (!clips.length) { toast('Wähle zuerst einen Clip, Sticker oder Text aus', 'error'); return; }
  const ids = new Set(clips.map((c) => c.id));
  useProject.getState().commit((d) => { for (const c of d.clips) if (ids.has(c.id)) c.keyframes = keyframesFor(c, a); });
  toast(clips.length > 1 ? `${label} auf ${clips.length} Clips gelegt` : `${label} angewendet`, 'ok');
}

// ── Presets ──
export async function savePreset(c: Clip, name: string, groups: string[]) {
  if (!groups.length) { toast('Wähle mindestens einen Teil aus', 'error'); return null; }
  const r = await save('preset', name, presetFromClip(c, groups));
  toast(`Preset „${r.name}“ gespeichert`, 'ok');
  return r;
}
/** Farb-Look aus fertigen Daten speichern (z. B. importierte Datei) */
export async function saveColorLook(name: string, data: Partial<Clip>) {
  const p: Preset = { groups: ['color'], data, duration: 0 };
  const r = await save('preset', name, p);
  toast(`Look „${r.name}“ gespeichert`, 'ok');
  return r;
}
export function applyPreset(p: Preset, target?: Clip, label = 'Preset') {
  const clips = selectedClips(target);
  if (!clips.length) { toast('Wähle zuerst einen Clip aus', 'error'); return; }
  const ids = new Set(clips.map((c) => c.id));
  useProject.getState().commit((d) => {
    d.clips = d.clips.map((c) => (ids.has(c.id) ? applyPresetTo(c, p) : c));
    packMainTrack(d); // Tempo kann die Länge ändern
  });
  toast(clips.length > 1 ? `${label} auf ${clips.length} Clips angewendet` : `${label} angewendet`, 'ok');
}

// ── Vorlagen: markierte Clips (Sequenz) oder das ganze Projekt ──
export async function saveTemplate(name: string, whole: boolean) {
  const st = useProject.getState();
  const d = st.project?.data;
  if (!d) return null;
  const clips = whole ? d.clips : selectedClips();
  if (!clips.length) { toast(whole ? 'Das Projekt ist leer' : 'Markiere zuerst Clips (Mehrfachauswahl)', 'error'); return null; }
  const r = await save('template', name, sequenceFrom(clips, whole ? d : undefined));
  toast(`Vorlage „${r.name}“ gespeichert (${clips.length} Clips)`, 'ok');
  return r;
}
/** Vorlage am Abspielkopf einfügen */
export function insertTemplate(seq: Sequence, label = 'Vorlage') {
  const st = useProject.getState();
  if (!st.project) return;
  const clips = instantiate(seq, st.time);
  st.commit((d) => {
    // Hauptspur-Clips der Reihe nach einschieben, alles andere obenauf (freie Spuren suchen)
    for (const c of clips.filter((x) => x.track === 'video').sort((a, b) => a.start - b.start)) insertMain(d, c, c.start);
    d.clips.push(...clips.filter((x) => x.track !== 'video'));
    settleLanes(d);
  });
  toast(`${label} eingefügt (${clips.length} Clips)`, 'ok');
}
/** Neues Projekt aus einer Vorlage (ganzes Projekt inkl. Format/Mischpult) */
export async function projectFromTemplate(seq: Sequence, name: string) {
  const p = await createProject(name);
  if (seq.project) Object.assign(p.data, JSON.parse(JSON.stringify(seq.project)));
  p.data.clips = instantiate(seq, 0);
  await db.projects.put(p);
  useProject.getState().open(p);
  toast(`Projekt aus Vorlage „${name}“ erstellt`, 'ok');
}

// ── Text-Vorlagen (Stil + Beispieltext) ──
export async function saveTextStyle(name: string, style: Partial<import('../types').TextStyle>) {
  const { words: _w, ...rest } = style as any;
  const r = await save('textstyle', name, rest);
  toast(`Text-Vorlage „${r.name}“ gespeichert`, 'ok');
  return r;
}
