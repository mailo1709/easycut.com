import { setSafePlatform, type SafePlatform } from '../ai/doctor';
import { create } from 'zustand';

export type PanelId =
  | 'edit' | 'audio' | 'text' | 'effects' | 'transitions' | 'library'
  | 'clip-basic' | 'clip-speed' | 'clip-volume' | 'clip-filter' | 'clip-effect' | 'clip-motion' | 'clip-transform'
  | 'clip-transition' | 'clip-text' | 'clip-textstyle' | 'clip-anim' | 'clip-overlay' | 'clip-chroma' | 'clip-mask'
  | 'clip-audio' | 'clip-voice' | 'clip-crop' | 'clip-audiofx' | 'clip-ai' | 'clip-color' | 'scopes' | 'mixer' | 'clip-adjust' | 'clip-presets' | 'clip-fx' | 'my-library' | 'clip-all' | 'project' | 'templates';

interface Toast { id: number; text: string; kind: 'info' | 'error' | 'ok' }
interface UI {
  toasts: Toast[];
  modal: null | 'export' | 'record' | 'library-manage' | 'downloads' | 'settings' | 'subtitles' | 'keys' | 'search' | 'draw' | 'multicam' | 'ki' | 'prompter' | 'story' | 'camera' | 'workspace';
  /** Offenes Bottom-Sheet (Handy) bzw. Inhalt der Seitenleiste (Tablet) */
  panel: PanelId | null;
  libraryTab: string;
  /** Clip, dessen Kontextmenü (Long-Press) offen ist */
  menuClip: { id: string; x: number; y: number; at: number } | null;
  fullscreen: boolean;
  /** Text-Clip im großen Eingabefeld (Doppeltipp) */
  textEdit: string | null;
  /** TikTok-Oberfläche in der Vorschau einblenden */
  safeZones: boolean;
  setSafeZones(on: boolean): void;
  /** Plattform für Sicherheitsbereiche */
  safePlatform: SafePlatform;
  setSafePlatform(p: SafePlatform): void;
  setTextEdit(id: string | null): void;
  /** Timeline-Werkzeug: Auswahl, Roll, Slip, Slide */
  tool: 'select' | 'roll' | 'slip' | 'slide';
  /** Mehrfachauswahl per Antippen (Touch) */
  multi: boolean;
  setTool(t: UI['tool']): void;
  setMulti(m: boolean): void;
  /** Vorschauqualität (kürzere Bildseite in Pixeln) – kleiner = flüssiger bei 4K */
  previewQ: number;
  setPreviewQ(q: number): void;
  /** Magnetisches Einrasten in der Timeline */
  snap: boolean;
  setSnap(on: boolean): void;
  toast(text: string, kind?: Toast['kind']): void;
  setModal(m: UI['modal']): void;
  setPanel(p: PanelId | null): void;
  setLibraryTab(t: string): void;
  setMenuClip(m: UI['menuClip']): void;
  setFullscreen(f: boolean): void;
}
let n = 0;
export const useUI = create<UI>((set) => ({
  toasts: [],
  modal: null,
  panel: null,
  libraryTab: 'user',
  menuClip: null,
  fullscreen: false,
  textEdit: null,
  safeZones: false,
  setSafeZones: (safeZones) => set({ safeZones }),
  safePlatform: 'tiktok',
  setSafePlatform: (safePlatform) => { setSafePlatform(safePlatform); set({ safePlatform }); },
  setTextEdit: (textEdit) => set({ textEdit }),
  tool: 'select',
  multi: false,
  setTool: (tool) => set({ tool }),
  setMulti: (multi) => set({ multi }),
  previewQ: (() => { try { return Number(localStorage.getItem('previewQ')) || 720; } catch { return 720; } })(),
  setPreviewQ: (previewQ) => { try { localStorage.setItem('previewQ', String(previewQ)); } catch { /* egal */ } set({ previewQ }); },
  snap: (() => { try { return localStorage.getItem('snap') !== '0'; } catch { return true; } })(),
  setSnap: (snap) => { try { localStorage.setItem('snap', snap ? '1' : '0'); } catch { /* egal */ } set({ snap }); },
  toast: (text, kind = 'info') => {
    const id = ++n;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 2500);
  },
  setModal: (modal) => set({ modal }),
  setPanel: (panel) => set({ panel }),
  setLibraryTab: (libraryTab) => set({ libraryTab }),
  setMenuClip: (menuClip) => set({ menuClip }),
  setFullscreen: (fullscreen) => set({ fullscreen }),
}));
export const toast = (t: string, k?: Toast['kind']) => useUI.getState().toast(t, k);
