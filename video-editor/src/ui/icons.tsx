// Einheitliche Linien-Symbole (lucide, offline im App-Paket) statt Emojis – zentral nach Werkzeug-ID
import type { LucideIcon } from 'lucide-react';
import {
  Scissors, TextCursorInput, CaseSensitive, WandSparkles, MoveHorizontal, SunDim, Volume2, Gauge, Aperture, Move, Blend, Layers, Wand,
  AudioLines, Sparkles, Diamond, CircleDashed, Eraser, AudioWaveform, Mic, Crop, Snowflake, Copy, Link, BringToFront, SendToBack, Palette,
  Star, Trash, CopyPlus, ChevronLeft, LayoutGrid, PencilRuler, Headphones, Type, Images, Settings, Share, LayoutTemplate, ClipboardPaste,
  Keyboard, ImageDown, Library, Download, FolderInput, Search, SlidersVertical, ChartColumn, Film, Clapperboard, Bot, Layers2, Disc3, Radio,
  PenTool, Video, Gauge as GaugeIcon, CalendarClock, ListChecks, ScrollText, BookOpenText, Camera,
  Lock, EyeOff, VolumeX, Magnet, MousePointer2, Columns2, MoveHorizontal as SlipIcon, ArrowLeftRight, AlignStartVertical, ArrowRightToLine,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  // Haupt-Reiter / Panels
  edit: PencilRuler, audio: Headphones, text: Type, effects: Sparkles, transitions: Blend, library: Images, templates: LayoutTemplate,
  mixer: SlidersVertical, scopes: ChartColumn, 'my-library': Star, project: Settings, search: Search,
  // Clip-Werkzeuge
  split: Scissors, 'clip-text': TextCursorInput, 'clip-textstyle': CaseSensitive, 'clip-anim': WandSparkles, 'clip-basic': MoveHorizontal,
  'clip-adjust': SunDim, 'clip-volume': Volume2, 'clip-speed': Gauge, 'clip-filter': Aperture, 'clip-motion': Move, 'clip-transition': Blend,
  'clip-overlay': Layers, 'clip-ai': Wand, 'clip-audiofx': AudioLines, 'clip-effect': Sparkles, 'clip-transform': Diamond, 'clip-mask': CircleDashed,
  'clip-chroma': Eraser, 'clip-audio': AudioWaveform, 'clip-voice': Mic, 'clip-crop': Crop, freeze: Snowflake, copy: Copy, group: Link,
  'layer-front': BringToFront, 'layer-back': SendToBack, 'clip-color': Palette, 'clip-presets': Star, 'clip-fx': ListChecks, delete: Trash, duplicate: CopyPlus,
  back: ChevronLeft, all: LayoutGrid,
  // Kacheln
  ki: WandSparkles, prompter: ScrollText, story: BookOpenText, camera: Camera, draw: PenTool, multicam: Video, proxy: GaugeIcon, record: Mic, export: Share, paste: ClipboardPaste, keys: Keyboard, frame: ImageDown, adjustLayer: Layers2, media: Images,
  // Startseite
  'home-templates': LayoutTemplate, 'home-library': Library, 'home-sounds': Disc3, 'home-effects': Sparkles, 'home-fonts': Type, 'home-ai': Bot,
  'home-downloads': Download, 'home-planner': CalendarClock, 'home-camera': Camera, 'home-import': FolderInput, 'home-settings': Settings, film: Film, clapper: Clapperboard, radio: Radio,
  lock: Lock, hidden: EyeOff, muted: VolumeX, magnet: Magnet, 'tool-select': MousePointer2, 'tool-roll': Columns2, 'tool-slip': SlipIcon, 'tool-slide': ArrowLeftRight,
  'align-start': AlignStartVertical, 'align-chain': ArrowRightToLine,
};

/** Symbol zu einer ID; unbekannt → Text-Ersatz (z. B. altes Zeichen) */
export function Icon({ id, size = 20, className = '', fallback }: { id: string; size?: number; className?: string; fallback?: string }) {
  const C = ICONS[id];
  if (!C) return <span className={className} style={{ fontSize: size * 0.9, lineHeight: 1 }}>{fallback ?? '•'}</span>;
  return <C size={size} strokeWidth={1.75} className={className} aria-hidden="true" />;
}
export const hasIcon = (id: string) => !!ICONS[id];
