// ───────────── Mediathek ─────────────
export type AssetKind = 'audio' | 'image' | 'video';
export type AssetCategory = 'music' | 'sfx' | 'image' | 'video' | 'overlay' | 'voice' | 'user' | 'transition';

export const MUSIC_MOODS = ['spannend', 'traurig', 'episch', 'chill', 'horror', 'lustig', 'elektronisch'] as const;
export const SFX_TYPES = ['whoosh', 'hit', 'impact', 'riser', 'drop', 'ambience', 'horror', 'comedy', 'ui', 'gaming', 'glitch', 'natur'] as const;
export const VIDEO_SUBS = ['natur', 'meer', 'stadt', 'weltraum', 'horror', 'hintergrund', 'greenscreen', 'cinematic', 'reisen', 'drohne', 'menschen', 'fahrzeuge', 'technik', 'sport', 'zeitlupe', 'zeitraffer', 'gaming'] as const;
export const IMAGE_SUBS = ['hintergrund', 'natur', 'textur', 'sticker', 'menschen', 'fahrzeuge', 'architektur', 'technik', 'gaming', 'abstrakt', 'stadt', 'verlauf', 'licht'] as const;

export interface Asset {
  id: string;
  kind: AssetKind;
  category: AssetCategory;
  /** Unterkategorie: Stimmung (Musik) bzw. Typ (Soundeffekt) */
  sub?: string;
  title: string;
  tags: string[];
  /** Kleingeschriebener Suchtext (Titel + Tags), für schnelle Suche */
  search: string;
  duration?: number;
  width?: number;
  height?: number;
  /** Pfad im OPFS (oder Schlüssel im IndexedDB-Fallback) */
  path: string;
  thumbPath?: string;
  /** Kleine Arbeitskopie (Proxy) für flüssige Vorschau – Export nutzt immer das Original */
  proxyPath?: string;
  /** Eigene Ordner (IDs aus library/folders) */
  folders?: string[];
  /** Nur im Speicher; in der DB in der Tabelle „peaks“ */
  peaks?: number[];
  /** Such-Index (Wörter aus Titel, Tags, Stimmung …) */
  words?: string[];
  bpm?: number;
  /** Von der Bild-KI vergebene Stichwörter (stehen auch in tags) */
  aiTags?: string[];
  genre?: string;
  source?: string;
  sourceUrl?: string;
  author?: string;
  license?: string;
  licenseUrl?: string;
  favorite: 0 | 1;
  /** Technische Daten aus der Datei (Bildrate, Codec, HDR/Log, Gerät/Objektiv) */
  tech?: { fps?: number; codec?: string; hdr?: string | null; dolbyVision?: boolean; logGuess?: boolean; model?: string; lens?: string; summary: string };
  pack?: string;
  size?: number;
  createdAt: number;
}

// ───────────── Projekt / Timeline ─────────────
/** adjust = Effekt-Spur (Einstellungsebene): wirkt auf alles, was darunter liegt */
export type TrackKind = 'video' | 'overlay' | 'text' | 'adjust' | 'voice' | 'music' | 'sfx';

// Gedämpfte Spurfarben (unterscheidbar, aber nicht grell – wie in Profi-Schnittprogrammen)
export const TRACKS: { kind: TrackKind; label: string; color: string; audio: boolean }[] = [
  { kind: 'text', label: 'Text', color: '#8f86b8', audio: false },
  { kind: 'adjust', label: 'Effekte', color: '#9a9ca3', audio: false },
  { kind: 'overlay', label: 'Overlay', color: '#ad8597', audio: false },
  { kind: 'video', label: 'Video/Bild', color: '#7c9db0', audio: false },
  { kind: 'voice', label: 'Voiceover', color: '#b89a68', audio: true },
  { kind: 'music', label: 'Musik', color: '#78a58f', audio: true },
  { kind: 'sfx', label: 'Sounds', color: '#8191b3', audio: true },
];

export type TransitionType =
  | 'crossfade' | 'fadeblack' | 'flashwhite'
  | 'wipeleft' | 'wiperight' | 'wipeup' | 'wipedown'
  | 'slideleft' | 'slideright' | 'slideup' | 'slidedown'
  | 'zoomin' | 'zoomout' | 'glitch' | 'blur' | 'circle' | 'pixelate' | 'spin'
  | 'clock' | 'blinds' | 'checker' | 'dissolve' | 'ripple' | 'doorway' | 'squeeze' | 'filmburn'
  | 'swirl' | 'zoomblur' | 'rgbsplit' | 'diamond' | 'barn' | 'flashblack'
  | 'whipleft' | 'whipright' | 'whipup' | 'whipdown' | 'zoompunch' | 'shake' | 'spin360' | 'lightleak' | 'stretch' | 'strips' | 'flip'
  /** Eigener Übergang aus einer Graustufen-Maske (dunkel = zuerst) */
  | 'luma';

/** Bewegungsart eines Übergangs */
export type TransitionEase = 'linear' | 'smooth' | 'fast' | 'slow' | 'bounce';
export interface Transition {
  type: TransitionType; duration: number; ease?: TransitionEase;
  /** nur bei 'luma': Masken-Asset, Kantenweichheit (0..0.5), umkehren */
  mask?: string; softness?: number; invert?: boolean;
}

export type KenBurnsPreset = 'none' | 'zoomin' | 'zoomout' | 'panleft' | 'panright' | 'panup' | 'pandown' | 'zoominleft' | 'zoominright';

export type TextAnim = 'none' | 'fade' | 'pop' | 'slideup' | 'slidedown' | 'typewriter' | 'zoom' | 'blur'
  | 'words' | 'bounce' | 'drop' | 'spin' | 'glitch' | 'slideleft' | 'slideright' | 'rise';

/** Dauer-Animation, solange der Text sichtbar ist */
export type TextLoop = 'none' | 'marquee' | 'pulse' | 'wave' | 'shake' | 'swing' | 'blink' | 'float' | 'heartbeat';

export interface TextStyle {
  content: string;
  font: string;
  size: number; // px bei 1080 Breite
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  x: number; // 0..1 (Mitte des Texts)
  y: number; // 0..1
  maxWidth: number; // 0..1 der Breite
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffset: number;
  box: boolean;
  boxColor: string;
  uppercase: boolean;
  animIn: TextAnim;
  animOut: TextAnim;
  animDuration: number;
  kind: 'title' | 'subtitle';
  /** Wort-für-Wort-Untertitel: Zeitstempel je Wort (Sekunden ab Clip-Start) */
  words?: { w: string; s: number; e: number }[];
  highlightColor?: string;
  /** Dauer-Animation (Lauftext, Pulsieren …) und ihr Tempo (1 = normal) */
  loop?: TextLoop;
  loopSpeed?: number;
  /** Laufweite in px (bei 1080 Breite), Zeilenabstand als Faktor der Schriftgröße (Standard 1,18) */
  letterSpacing?: number;
  lineHeight?: number;
  /** Farbverlauf statt einfarbig (Winkel in Grad, 0 = links → rechts) */
  gradient?: { on: boolean; from: string; to: string; angle: number };
  /** Leuchten um die Buchstaben */
  glow?: { color: string; size: number };
  /** Grafik-Element: Bauchbinden-Balken, Unterstrich, Sprechblase, Pfeil */
  deco?: TextDeco;
  decoColor?: string;
  arrowDir?: 'left' | 'right' | 'up' | 'down';
  /** Animations-Feinheiten: Stärke der Bewegung (1 = normal), eigene Dauer fürs Ausblenden */
  animStrength?: number;
  animOutDuration?: number;
}
export type TextDeco = 'none' | 'bar' | 'underline' | 'callout' | 'arrow';

/** Transformation eines visuellen Clips (Mitte x/y normiert, Größe 1 = bildfüllend) */
export interface Transform { x: number; y: number; scale: number; rotation: number; opacity: number }
/** Bewegungskurve vom vorigen Keyframe bis zu diesem */
export type KeyEase = 'linear' | 'ease' | 'in' | 'out' | 'bounce' | 'elastic' | 'hold' | 'spring' | 'expo' | 'back' | 'smooth' | 'custom';
export interface Keyframe extends Transform {
  t: number /* Sekunden ab Clip-Start */; ease?: KeyEase;
  /** Eigene Bézier-Kurve (ease = 'custom'): Griffe [x1, y1, x2, y2], x in 0..1 */
  bez?: [number, number, number, number];
}
/** Farbrad: Punkt im Kreis (x/y −1..1, Rot rechts) + Helligkeit (−1..1) */
export interface Wheel { x: number; y: number; l: number }
/** Kurvenpunkt [Eingang, Ausgang] 0..1 */
export type CurvePt = [number, number];
export interface ColorGrade {
  lift?: Wheel; gamma?: Wheel; gain?: Wheel; offset?: Wheel;
  curves?: { m?: CurvePt[]; r?: CurvePt[]; g?: CurvePt[]; b?: CurvePt[] };
  /** 8 Farbbereiche (siehe color/grade.ts) × [Farbton −1..1, Sättigung −1..1, Helligkeit −1..1] */
  hsl?: number[][];
  /** Farbe auswählen (Qualifier) und nur dort ändern */
  qual?: {
    on: boolean; hue: number; width: number; sat: [number, number]; lum: [number, number]; soft: number;
    invert: boolean; show: boolean; dHue: number; dSat: number; dLum: number;
  };
  tint?: number;      // −1 (grün) .. +1 (magenta)
  vibrance?: number;  // −1..1
  shadows?: number;   // −1..1
  highlights?: number; // −1..1
  whites?: number;    // −1..1 Weißpunkt
  blacks?: number;    // −1..1 Schwarzpunkt
  hue?: number;       // −1..1 = −180°..+180° Farbton gesamt
  sharpen?: number;   // 0..1 Schärfe (Unscharf-Maskierung)
  /** Bereich (Power Window): Korrektur wirkt nur innerhalb – Bildkoordinaten 0..1, (0,0) oben links */
  window?: GradeWindow;
  /** Schritte, die vorübergehend ausgeschaltet sind (Einstellung bleibt erhalten) – siehe color/looks.ts STEPS */
  bypass?: string[];
}
export type WindowShape = 'circle' | 'rect' | 'linear' | 'free';
export interface GradeWindow {
  shape: WindowShape;
  /** Mitte */
  x: number; y: number;
  /** Breite/Höhe (Anteil der Bildbreite bzw. -höhe); bei „Verlauf“ ist h die Breite des Übergangs */
  w: number; h: number;
  /** Drehung in Grad */
  rot: number;
  /** weiche Kante 0..1 */
  feather: number;
  invert: boolean;
  /** freie Form: Punkte relativ zur Mitte (3..12) */
  pts?: [number, number][];
  /** verfolgte Mitte über die Zeit (Sekunden ab Clip-Start) */
  path?: { t: number; x: number; y: number }[];
}
export interface ChromaKey { color: string; similarity: number; smoothness: number }
export type MaskShape = 'none' | 'circle' | 'rect' | 'rounded' | 'heart' | 'star' | 'linear';
export interface Mask { shape: MaskShape; x: number; y: number; w: number; h: number; feather: number; invert: boolean }
export type SpeedCurve = 'custom' | 'none' | 'rampup' | 'rampdown' | 'bullet' | 'montage' | 'flash';

/** Equalizer-Bänder (Hz) – Reihenfolge der Werte in AudioFx.eq */
export const EQ_BANDS = [60, 250, 1000, 4000, 12000] as const;

export interface AudioFx {
  /** Verstärkung je Band in dB (−12..+12) */
  eq?: number[];
  bass?: number;    // dB, Tiefen-Regler (Low-Shelf 120 Hz)
  treble?: number;  // dB, Höhen-Regler (High-Shelf 6 kHz)
  echo?: { mix: number; time: number; feedback: number };
  reverb?: { mix: number; size: number };
  distortion?: number; // 0..1
  pan?: number;        // −1 (links) .. +1 (rechts)
  mono?: boolean;
}

export interface Clip {
  id: string;
  track: TrackKind;
  /** Startzeit auf der Timeline (s) */
  start: number;
  /** Dauer auf der Timeline (s) */
  duration: number;
  assetId?: string;
  /** Startpunkt in der Quelle (s) */
  inPoint: number;
  speed: number;
  volume: number; // 0..2
  fadeIn: number;
  fadeOut: number;
  // visuell
  transitionIn?: Transition;
  filter?: string;
  filterIntensity?: number;
  kenBurns?: KenBurnsPreset;
  shake?: number; // 0..1
  fit?: 'cover' | 'contain';
  /** Eigenes Seitenverhältnis dieser Szene (z. B. 16:9 im 9:16-Projekt), Rest mit Unschärfe/Farbe gefüllt. Nicht-destruktiv. */
  frame?: ClipFrame;
  opacity?: number;
  blend?: 'normal' | 'screen' | 'multiply' | 'add';
  /** Visueller Effekt (siehe engine/effects.ts) */
  effect?: string;
  effectIntensity?: number;
  /** Tempo des Effekts (1 = normal) */
  effectSpeed?: number;
  transform?: Transform;
  keyframes?: Keyframe[];
  chroma?: ChromaKey;
  mask?: Mask;
  reverse?: boolean;
  speedCurve?: SpeedCurve;
  /** Eigene Tempo-Keyframes (speedCurve = 'custom'): relative Geschwindigkeit an gleich verteilten Punkten */
  speedPts?: number[];
  /** Bewegungsunschärfe aus echter Keyframe-Bewegung: Verschlusszeit-Anteil 0..1 (0,5 = 180°) */
  motionBlur?: number;
  /** Automatisch erzeugter Untertitel (wird beim erneuten Erkennen ersetzt) */
  autoSub?: boolean;
  /** Von der KI-Regie erzeugt (wird beim erneuten Erstellen ersetzt) */
  ai?: boolean;
  /** Aufnahme aus dem Teleprompter (Abschnitts-ID) */
  take?: string;
  /** Person freistellen (Hintergrund entfernen, MediaPipe) */
  cutout?: boolean;
  /** Farbkorrektur (manuell oder Auto-Farbe), wirkt zusätzlich zum Filter */
  adjust?: { exposure: number; contrast: number; saturation: number; temperature: number };
  /** Farb-Look (3D-LUT, siehe library/lut.ts) */
  lut?: string;
  lutIntensity?: number;
  /** zweite LUT, wird über die erste gelegt */
  lut2?: string;
  lut2Intensity?: number;
  /** Profi-Farbkorrektur der Farbseite (Räder, Kurven, HSL, Auswahl) */
  grade?: ColorGrade;
  /** Spiegeln */
  flipX?: boolean;
  flipY?: boolean;
  /** Zuschneiden: Anteile (0..1), die links/oben/rechts/unten abgeschnitten werden */
  crop?: { l: number; t: number; r: number; b: number };
  /** Standbild: zeigt durchgehend das Bild bei inPoint (ohne Ton) */
  freeze?: boolean;
  /** Spur-Nummer innerhalb der Spurart (0 = unterste); Hauptspur immer 0 */
  lane?: number;
  /** Gruppe: Clips mit gleicher Gruppen-ID bewegen sich gemeinsam */
  group?: string;
  /** Live-Tonbearbeitung (zerstörungsfrei) */
  audioFx?: AudioFx;
  /** Lautstärke-Verlauf: Faktor v (0..2) zur Zeit t (Sekunden ab Clip-Start), linear verbunden */
  volumeKeys?: { t: number; v: number }[];
  /** Stimm-Effekt für Voiceover/Audio */
  voiceFx?: string;
  // Text
  text?: TextStyle;
  /** Vorübergehend ausgeschaltete Effekte (bleiben eingestellt, wirken aber nicht) – siehe engine/activeFx.ts */
  bypass?: string[];
}

/** Einstellungen einer Spur (Schlüssel: „Art:Nummer“, z. B. „overlay:1“) */
export interface TrackState {
  locked?: boolean; hidden?: boolean; muted?: boolean; name?: string;
  /** Spurhöhe: klein, normal, groß */
  size?: 'S' | 'M' | 'L';
  /** Mischpult: Lautstärke der Spur (Faktor, 1 = 0 dB), Balance (−1 links … +1 rechts), Solo */
  gain?: number; pan?: number; solo?: boolean;
  /** Kompressor der Spur (dB, Verhältnis, Sekunden, Aufholverstärkung dB) */
  comp?: TrackComp;
}
export interface TrackComp { on: boolean; threshold: number; ratio: number; attack: number; release: number; makeup: number }
export interface Marker { id: string; t: number; label?: string; color?: string }

export interface ProjectData {
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  ducking: { enabled: boolean; level: number; attack: number; release: number };
  masterVolume: number;
  /** Zuletzt gemessene/angeglichene Lautheit (LUFS) */
  loudness?: { target: number; measured: number };
  background: string;
  /** Spur-Einstellungen und Anzahl angezeigter Spuren je Art */
  tracks?: Record<string, TrackState>;
  laneCount?: Partial<Record<TrackKind, number>>;
  /** Marker (Kapitel) auf der Zeitachse */
  markers?: Marker[];
  /** In- und Out-Punkt (z. B. für Export eines Bereichs) */
  range?: { in?: number; out?: number };
  /** Zuletzt benutzte Einstellungen der KI-Regie (für Anweisungen wie „kürzer“) */
  aiDirector?: Record<string, unknown>;
  /** Teleprompter: Skript, Abschnitte und Aufnahmen */
  prompter?: import('./prompter/sections').PrompterState;
  /** Story Factory: Produktionsplan */
  story?: import('./story/plan').StoryPlan;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  data: ProjectData;
  thumb?: string; // data-URL
  archived?: boolean;
  /** Arbeitsstand: Idee, In Arbeit, Fertig, Gepostet */
  status?: import('./library/projectCheck').ProjectStatus;
}

export interface ProjectVersion { id?: number; projectId: string; at: number; name: string; data: ProjectData }

/** Seitenverhältnisse für neue Projekte (Breite × Höhe in Pixeln bei 1080p) */
export const ASPECTS: { id: string; label: string; w: number; h: number; hint: string }[] = [
  { id: '9:16', label: '9:16', w: 1080, h: 1920, hint: 'TikTok, Reels, Shorts' },
  { id: '16:9', label: '16:9', w: 1920, h: 1080, hint: 'YouTube' },
  { id: '1:1', label: '1:1', w: 1080, h: 1080, hint: 'Instagram-Post' },
  { id: '4:5', label: '4:5', w: 1080, h: 1350, hint: 'Instagram-Hochformat' },
  { id: '3:4', label: '3:4', w: 1080, h: 1440, hint: 'iPad' },
  { id: '21:9', label: '21:9', w: 2520, h: 1080, hint: 'Kino' },
];

export function emptyProjectData(): ProjectData {
  return {
    width: 1080,
    height: 1920,
    fps: 30,
    clips: [],
    ducking: { enabled: true, level: 0.25, attack: 0.25, release: 0.5 },
    masterVolume: 1,
    background: '#000000',
  };
}

export const uid = () =>
  (crypto as any).randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

export interface ClipFrame { aspect: number; bg: 'blur' | 'color' | 'none'; color?: string }
