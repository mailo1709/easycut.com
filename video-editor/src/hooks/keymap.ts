// Tastenkürzel als Aktionsliste: Standardbelegung + eigene Belegung (pro Gerät gespeichert)
import { useProject, saveNow } from '../store/projectStore';
import { useUI, toast } from '../store/uiStore';
import { togglePlay, seek, play, pause } from '../engine/player';
import { splitAtPlayhead, deleteSelected, duplicateSelected } from '../store/actions';
import { addMarker, removeMarkerAt, setRangePoint, clearRange, jumpPoint, selectAll } from '../store/timelineActions';
import { copySelected, pasteAtPlayhead } from '../store/editActions';
import { usePro, WORKSPACES } from '../ui/proStore';

let shuttle: number | null = null;
const stopShuttle = () => { if (shuttle) { clearInterval(shuttle); shuttle = null; } };
const st = () => useProject.getState();
const fps = () => st().project?.data.fps ?? 30;

export interface KeyAction { id: string; group: string; label: string; keys: string[]; run: () => void }

export const ACTIONS: KeyAction[] = [
  { id: 'play', group: 'Wiedergabe', label: 'Abspielen / Pause', keys: ['space'], run: () => { stopShuttle(); togglePlay(); } },
  { id: 'stop', group: 'Wiedergabe', label: 'Stopp (K)', keys: ['k'], run: () => { stopShuttle(); pause(); } },
  { id: 'forward', group: 'Wiedergabe', label: 'Vorwärts abspielen (L)', keys: ['l'], run: () => { stopShuttle(); if (!st().playing) play(); } },
  { id: 'back', group: 'Wiedergabe', label: 'Rückwärts spulen (J)', keys: ['j'], run: () => { pause(); if (!shuttle) shuttle = window.setInterval(() => { const t = st().time; if (t <= 0) stopShuttle(); else seek(t - 1 / 15); }, 66); } },
  { id: 'frameBack', group: 'Navigation', label: 'Ein Bild zurück', keys: ['arrowleft'], run: () => seek(st().time - 1 / fps()) },
  { id: 'frameFwd', group: 'Navigation', label: 'Ein Bild vor', keys: ['arrowright'], run: () => seek(st().time + 1 / fps()) },
  { id: 'secBack', group: 'Navigation', label: 'Eine Sekunde zurück', keys: ['shift+arrowleft'], run: () => seek(st().time - 1) },
  { id: 'secFwd', group: 'Navigation', label: 'Eine Sekunde vor', keys: ['shift+arrowright'], run: () => seek(st().time + 1) },
  { id: 'prevPoint', group: 'Navigation', label: 'Voriger Schnitt / Marker', keys: ['arrowup'], run: () => jumpPoint(-1) },
  { id: 'nextPoint', group: 'Navigation', label: 'Nächster Schnitt / Marker', keys: ['arrowdown'], run: () => jumpPoint(1) },
  { id: 'start', group: 'Navigation', label: 'Zum Anfang', keys: ['home'], run: () => seek(0) },
  { id: 'end', group: 'Navigation', label: 'Zum Ende', keys: ['end'], run: () => { const d = st().project?.data; if (d) seek(Math.max(0, ...d.clips.map((c) => c.start + c.duration))); } },
  { id: 'zoomIn', group: 'Navigation', label: 'Timeline vergrößern', keys: ['+', '='], run: () => st().setZoom(st().zoom * 1.25) },
  { id: 'zoomOut', group: 'Navigation', label: 'Timeline verkleinern', keys: ['-'], run: () => st().setZoom(st().zoom / 1.25) },
  { id: 'split', group: 'Schnitt', label: 'Teilen am Abspielkopf', keys: ['mod+b', 's'], run: () => splitAtPlayhead() },
  { id: 'delete', group: 'Schnitt', label: 'Löschen', keys: ['backspace', 'delete'], run: () => deleteSelected(false) },
  { id: 'ripple', group: 'Schnitt', label: 'Löschen + Lücke schließen', keys: ['shift+backspace', 'shift+delete'], run: () => deleteSelected(true) },
  { id: 'copy', group: 'Schnitt', label: 'Kopieren', keys: ['mod+c'], run: () => copySelected() },
  { id: 'cut', group: 'Schnitt', label: 'Ausschneiden', keys: ['mod+x'], run: () => { copySelected(); deleteSelected(true); } },
  { id: 'paste', group: 'Schnitt', label: 'Einfügen', keys: ['mod+v'], run: () => pasteAtPlayhead() },
  { id: 'duplicate', group: 'Schnitt', label: 'Duplizieren', keys: ['mod+d'], run: () => duplicateSelected() },
  { id: 'selectAll', group: 'Schnitt', label: 'Alles auswählen', keys: ['mod+a'], run: () => selectAll() },
  { id: 'deselect', group: 'Schnitt', label: 'Auswahl aufheben', keys: ['escape'], run: () => { st().select(null); useUI.getState().setMulti(false); useUI.getState().setTool('select'); } },
  { id: 'marker', group: 'Marker', label: 'Marker setzen', keys: ['m'], run: () => addMarker() },
  { id: 'markerRemove', group: 'Marker', label: 'Marker entfernen', keys: ['shift+m'], run: () => removeMarkerAt() },
  { id: 'snap', group: 'Schnitt', label: 'Einrasten an/aus', keys: ['shift+s'], run: () => { const on = !useUI.getState().snap; useUI.getState().setSnap(on); toast(on ? 'Einrasten an' : 'Einrasten aus'); } },
  { id: 'in', group: 'Marker', label: 'In-Punkt', keys: ['i'], run: () => setRangePoint('in') },
  { id: 'out', group: 'Marker', label: 'Out-Punkt', keys: ['o'], run: () => setRangePoint('out') },
  { id: 'clearRange', group: 'Marker', label: 'In/Out entfernen', keys: ['alt+x'], run: () => clearRange() },
  { id: 'toolSelect', group: 'Werkzeuge', label: 'Auswahl-Werkzeug', keys: ['v'], run: () => useUI.getState().setTool('select') },
  { id: 'toolRoll', group: 'Werkzeuge', label: 'Roll-Werkzeug', keys: ['n'], run: () => useUI.getState().setTool('roll') },
  { id: 'toolSlip', group: 'Werkzeuge', label: 'Slip-Werkzeug', keys: ['y'], run: () => useUI.getState().setTool('slip') },
  { id: 'toolSlide', group: 'Werkzeuge', label: 'Slide-Werkzeug', keys: ['u'], run: () => useUI.getState().setTool('slide') },
  { id: 'undo', group: 'Projekt', label: 'Rückgängig', keys: ['mod+z'], run: () => st().undo() },
  { id: 'redo', group: 'Projekt', label: 'Wiederherstellen', keys: ['mod+shift+z', 'mod+y'], run: () => st().redo() },
  { id: 'save', group: 'Projekt', label: 'Speichern', keys: ['mod+s'], run: () => { saveNow().then(() => toast('Gespeichert', 'ok')); } },
  { id: 'export', group: 'Projekt', label: 'Exportieren', keys: ['mod+e'], run: () => useUI.getState().setModal('export') },
  { id: 'record', group: 'Projekt', label: 'Voiceover aufnehmen', keys: ['r'], run: () => useUI.getState().setModal('record') },
  { id: 'search', group: 'Projekt', label: 'Suchen (Wohin willst du?)', keys: ['mod+k', '/'], run: () => useUI.getState().setModal('search') },
  { id: 'mixer', group: 'Projekt', label: 'Mischpult öffnen', keys: ['alt+m'], run: () => useUI.getState().setPanel('mixer') },
  { id: 'keys', group: 'Projekt', label: 'Tastenkürzel anzeigen', keys: ['?'], run: () => useUI.getState().setModal('keys') },
  { id: 'proToggle', group: 'Ansicht', label: 'Einfach / Profi umschalten', keys: ['alt+p'], run: () => usePro.getState().setPro(!usePro.getState().pro) },
  ...WORKSPACES.map((w, i) => ({ id: `ws-${w.id}`, group: 'Ansicht', label: `Arbeitsbereich ${w.label}`, keys: [`alt+${i + 1}`], run: () => { usePro.getState().setPro(true); usePro.getState().setWorkspace(w.id); } })),
];

/** Kombinationen, die iPadOS/Safari selbst belegt (nicht verwendbar) */
export const RESERVED = ['mod+tab', 'mod+space', 'mod+h', 'mod+q', 'mod+w', 'mod+t', 'mod+n', 'mod+r', 'mod+l'];

/** Taste + Zusatztasten eines Tastendrucks als Text, z. B. „mod+shift+z“ */
export function comboOf(e: KeyboardEvent): string {
  let k = e.key.toLowerCase();
  // ⌥ erzeugt auf Mac-Tastaturen Sonderzeichen (⌥X = ≈) → dann die Taste selbst nehmen
  if (e.altKey && /^(Key[A-Z]|Digit\d)$/.test(e.code)) k = e.code.slice(-1).toLowerCase();
  if (k === ' ') k = 'space';
  if (['meta', 'control', 'shift', 'alt'].includes(k)) return '';
  const p: string[] = [];
  if (e.metaKey || e.ctrlKey) p.push('mod');
  if (e.altKey) p.push('alt');
  // ⇧ nur bei Buchstaben, Ziffern und benannten Tasten – bei Zeichen wie „+“ oder „?“ steckt es schon im Zeichen
  if (e.shiftKey && (k.length > 1 || /^[a-z0-9]$/.test(k))) p.push('shift');
  return [...p, k].join('+');
}

/** Anzeige: „mod+shift+z“ → „⇧⌘Z“ */
export function prettyCombo(c: string): string {
  const parts = c.split('+');
  const key = parts.pop() || '+';
  const sym: Record<string, string> = { mod: '⌘', shift: '⇧', alt: '⌥' };
  const names: Record<string, string> = { space: 'Leertaste', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', backspace: '⌫', delete: '⌦', escape: 'Esc', home: 'Pos1', end: 'Ende', '': '+' };
  return parts.map((p) => sym[p] ?? p).join('') + (names[key] ?? key.toUpperCase());
}

const STORE = 'seacut.keys';
export function loadBindings(): Record<string, string[]> { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
export function saveBindings(b: Record<string, string[]>) { try { localStorage.setItem(STORE, JSON.stringify(b)); } catch { /* privat */ } }
export const keysOf = (a: KeyAction, b = loadBindings()) => b[a.id] ?? a.keys;

/** Tastenkombination → Aktion (eigene Belegung hat Vorrang) */
export function buildMap(b = loadBindings()): Map<string, KeyAction> {
  const m = new Map<string, KeyAction>();
  for (const a of ACTIONS) for (const k of keysOf(a, b)) if (!m.has(k)) m.set(k, a);
  return m;
}
