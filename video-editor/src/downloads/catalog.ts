// Paketkatalog des Download-Centers. Volle Mengen ≈ 200 GB; der „50-GB-Plan“ (PLAN_50) lädt gezielt weniger je Paket.
import type { AssetCategory } from '../types';
import type { Kind, SourceId } from './sources';

export interface PackageDef {
  id: string;
  group: 'Videos' | 'Musik' | 'Sounds' | 'Bilder';
  label: string;
  icon: string;
  category: AssetCategory;
  sub: string;
  kind: Kind;
  target: number;
  /** Durchschnittliche Dateigröße in MB (für die Schätzung) */
  avgMB: number;
  sources: SourceId[];
  queries: string[];
  minDuration?: number;
  maxDuration?: number;
}

const V = (sub: string, label: string, icon: string, target: number, queries: string[]): PackageDef =>
  ({ id: `video-${sub}`, group: 'Videos', label, icon, category: 'video', sub, kind: 'video', target, avgMB: 24, sources: ['pixabay'], queries });
const M = (sub: string, label: string, icon: string, queries: string[]): PackageDef =>
  ({ id: `music-${sub}`, group: 'Musik', label, icon, category: 'music', sub, kind: 'music', target: 250, avgMB: 4.5, sources: ['freesound', 'openverse'], queries, minDuration: 30, maxDuration: 420 });
const S = (sub: string, label: string, icon: string, target: number, queries: string[]): PackageDef =>
  ({ id: `sfx-${sub}`, group: 'Sounds', label, icon, category: 'sfx', sub, kind: 'sfx', target, avgMB: 0.25, sources: ['freesound', 'openverse'], queries, maxDuration: 30 });
const I = (sub: string, label: string, icon: string, target: number, queries: string[], extra: Partial<PackageDef> = {}): PackageDef =>
  ({ id: `image-${sub}`, group: 'Bilder', label, icon, category: 'image', sub, kind: 'image', target, avgMB: 0.45, sources: ['pixabay', 'openverse'], queries, ...extra });

export const CATALOG: PackageDef[] = [
  V('natur', 'Natur', '🌲', 600, ['forest', 'waterfall', 'mountains', 'flowers', 'clouds timelapse', 'sunset', 'river', 'rain', 'snow', 'autumn leaves', 'desert', 'aerial landscape']),
  V('meer', 'Meer & Schiff', '🌊', 600, ['ocean waves', 'sea', 'beach', 'underwater', 'ship', 'cruise', 'harbor', 'surf', 'island', 'coral reef', 'storm sea', 'lighthouse']),
  V('stadt', 'Stadt', '🏙️', 550, ['city night', 'traffic', 'skyline', 'street', 'neon lights', 'subway', 'people walking', 'timelapse city', 'rooftop', 'bridge', 'downtown']),
  V('weltraum', 'Weltraum', '🌌', 400, ['space', 'galaxy', 'stars', 'planet', 'nebula', 'earth from space', 'moon', 'milky way', 'astronaut', 'universe']),
  V('horror', 'Horror-Atmosphäre', '👻', 450, ['dark forest', 'fog', 'abandoned', 'creepy', 'haunted house', 'candle dark', 'storm night', 'cemetery', 'smoke dark', 'old corridor']),
  V('hintergrund', 'Hintergründe & Loops', '🎨', 600, ['abstract background', 'particles', 'bokeh', 'loop background', 'gradient', 'light rays', 'smoke', 'ink', 'geometric', 'liquid', 'glitter', 'light leak']),
  V('greenscreen', 'Green Screen', '🟩', 400, ['green screen', 'greenscreen', 'chroma key', 'green background', 'green screen effect', 'green screen animation']),
  V('cinematic', 'Cinematic', '🎬', 300, ['cinematic', 'film look', 'moody', 'golden hour', 'silhouette', 'dramatic sky', 'slow motion cinematic']),
  V('reisen', 'Reisen', '✈️', 300, ['travel', 'airport', 'road trip', 'hotel', 'tourist', 'old town', 'market', 'train journey']),
  V('drohne', 'Drohnenaufnahmen', '🚁', 300, ['drone', 'aerial', 'aerial view', 'bird eye view', 'drone coast', 'drone city', 'flyover']),
  V('menschen', 'Menschen', '🧑', 300, ['people', 'friends', 'dancing', 'crowd', 'portrait', 'family', 'walking', 'laughing']),
  V('fahrzeuge', 'Fahrzeuge', '🚗', 250, ['car', 'driving', 'motorcycle', 'train', 'airplane', 'boat', 'truck', 'highway']),
  V('technik', 'Technik', '💻', 250, ['technology', 'computer', 'smartphone', 'data', 'circuit', 'robot', 'code', 'server']),
  V('sport', 'Sport', '⚽', 250, ['sport', 'football', 'running', 'gym', 'basketball', 'surfing', 'skateboard', 'cycling']),
  V('zeitlupe', 'Zeitlupe', '🐌', 200, ['slow motion', 'slowmotion', 'splash slow motion', 'slow motion water', 'slow motion hair']),
  V('zeitraffer', 'Zeitraffer', '⏩', 200, ['timelapse', 'time lapse', 'hyperlapse', 'clouds timelapse', 'night timelapse', 'stars timelapse']),
  V('gaming', 'Gaming-Look', '🎮', 200, ['neon', 'retro arcade', 'cyberpunk', 'futuristic', 'glitch', 'synthwave', 'hud']),
  V('architektur', 'Gebäude & Architektur', '🏛️', 300, ['architecture', 'building', 'skyscraper', 'church', 'castle', 'interior', 'facade', 'construction site']),
  V('alltag', 'Alltag', '☕', 400, ['coffee', 'cooking', 'office work', 'shopping', 'home', 'morning routine', 'typing laptop', 'supermarket', 'commute']),
  V('doku', 'Doku-B-Roll', '📽️', 400, ['documentary', 'archive', 'old film', 'factory', 'farm', 'village', 'hands working', 'craft', 'library', 'map']),

  M('spannend', 'Spannend', '😬', ['suspense', 'tension', 'thriller', 'mystery', 'dramatic', 'investigation']),
  M('traurig', 'Traurig', '😢', ['sad piano', 'melancholic', 'emotional', 'sad strings', 'nostalgic', 'heartbreak']),
  M('episch', 'Episch', '⚔️', ['epic orchestral', 'cinematic', 'trailer', 'heroic', 'epic drums', 'battle']),
  M('chill', 'Chill / Lo-Fi', '☕', ['lofi', 'chill', 'ambient music', 'relaxing', 'chillhop', 'jazz loop']),
  M('horror', 'Horror', '🩸', ['horror music', 'creepy music', 'dark ambient', 'scary', 'drone dark', 'halloween']),
  M('lustig', 'Lustig', '🤪', ['funny music', 'comedy', 'ukulele', 'quirky', 'cartoon', 'happy']),
  M('elektronisch', 'Elektronisch', '🎛️', ['electronic', 'edm', 'synthwave', 'techno', 'house music', 'future bass']),

  S('whoosh', 'Whoosh', '💨', 1200, ['whoosh', 'swoosh', 'swish', 'transition', 'air pass', 'fast by']),
  S('hit', 'Hit', '👊', 1100, ['hit', 'punch', 'slam', 'knock', 'thud', 'smack']),
  S('impact', 'Impact', '💥', 1000, ['impact', 'cinematic boom', 'explosion', 'trailer hit', 'bass drop', 'braam']),
  S('riser', 'Riser', '📈', 800, ['riser', 'uplifter', 'build up', 'tension rise', 'reverse cymbal', 'sweep']),
  S('ambience', 'Ambience', '🌫️', 1500, ['ambience', 'ocean waves', 'ship engine', 'rain', 'wind', 'crowd', 'city ambience', 'forest ambience', 'night', 'room tone']),
  S('horror', 'Horror', '😱', 1200, ['scream', 'creepy', 'ghost', 'horror', 'heartbeat', 'door creak', 'whisper', 'monster']),
  S('comedy', 'Comedy', '🤡', 1000, ['cartoon', 'boing', 'funny', 'fail', 'laugh', 'squeak', 'slide whistle', 'pop']),
  S('ui', 'UI & Klicks', '🔘', 1100, ['click', 'notification', 'pop', 'button', 'ding', 'typing', 'beep', 'swipe']),
  S('natur', 'Natur', '🐦', 1100, ['birds', 'water stream', 'thunder', 'fire crackling', 'insects', 'waves', 'leaves', 'rain drops']),
  S('drop', 'Drops', '⬇️', 800, ['bass drop', 'drop', 'sub drop', 'downlifter', 'boom drop']),
  S('explosion', 'Explosionen', '🧨', 800, ['explosion', 'blast', 'detonation', 'firework', 'debris']),
  S('film', 'Filmisch', '🎞️', 1000, ['cinematic', 'trailer', 'suspense hit', 'tension', 'stinger', 'drone sound']),
  S('gaming', 'Gaming', '🕹️', 1000, ['game', '8 bit', 'arcade', 'power up', 'coin', 'level up', 'retro game']),

  I('hintergrund', 'Hintergründe', '🖼️', 7000, ['background', 'wallpaper', 'sky', 'sunset', 'night sky', 'ocean', 'city night', 'fog', 'mountains', 'space', 'abstract', 'gradient', 'beach', 'forest', 'storm', 'desert', 'texture paper', 'dark background']),
  I('natur', 'Natur & Reise', '🏝️', 5000, ['nature', 'travel', 'cruise ship', 'island', 'harbor', 'lighthouse', 'waterfall', 'animals', 'flowers', 'landscape', 'tropical', 'snow']),
  I('textur', 'Texturen', '🧱', 3000, ['texture', 'grunge', 'paper', 'wood', 'concrete', 'metal', 'fabric', 'marble', 'rust']),
  I('menschen', 'Menschen', '🧑', 3000, ['people', 'portrait', 'friends', 'family', 'woman', 'man', 'children', 'crowd']),
  I('fahrzeuge', 'Fahrzeuge', '🚗', 2000, ['car', 'motorcycle', 'train', 'airplane', 'ship', 'bicycle', 'vintage car']),
  I('architektur', 'Architektur', '🏛️', 2500, ['architecture', 'building', 'bridge', 'church', 'interior', 'skyscraper', 'castle']),
  I('stadt', 'Städte', '🌆', 2500, ['city', 'street', 'skyline', 'night city', 'alley', 'downtown', 'rooftop']),
  I('technik', 'Technik', '💻', 2000, ['technology', 'computer', 'smartphone', 'circuit', 'robot', 'laptop', 'gadget']),
  I('gaming', 'Gaming-Look', '🎮', 2000, ['neon', 'cyberpunk', 'retro', 'arcade', 'futuristic', 'synthwave']),
  I('abstrakt', 'Abstrakt', '🌀', 2500, ['abstract', 'fractal', 'geometric', 'liquid', 'smoke', 'colorful', 'pattern']),
  I('sticker', 'Sticker (transparent)', '⭐', 3000, ['emoji', 'arrow', 'icon', 'star', 'heart', 'speech bubble', 'badge', 'frame', 'sticker', 'cartoon'], { kind: 'sticker', sources: ['pixabay'], avgMB: 0.25 }),
  I('filmkorn', 'Filmkörnung & Staub', '🎞️', 800, ['film grain', 'film texture', 'dust scratches', 'old film overlay', 'noise texture'], { category: 'overlay', avgMB: 0.6 }),
  I('licht', 'Licht & Schatten', '💡', 1500, ['light leak', 'light rays', 'shadow leaves', 'window shadow', 'sun rays', 'lens flare', 'bokeh lights'], { category: 'overlay', avgMB: 0.5 }),
  I('doku', 'Doku-Elemente', '🗺️', 1500, ['old map', 'old paper', 'newspaper', 'vintage photo', 'document', 'stamp', 'polaroid frame', 'notebook paper']),
  I('overlay', 'Overlays', '✨', 2000, ['light leak', 'bokeh', 'lens flare', 'film grain', 'dust', 'smoke overlay', 'sparkle', 'rain overlay', 'snow overlay'], { category: 'overlay', avgMB: 0.5 }),
];

export const estimateBytes = (p: PackageDef, target = p.target) => target * p.avgMB * 1024 * 1024;

/**
 * 50-GB-Plan (Zielwerte aus dem Projektauftrag): gezielte Mengen je Paket.
 * Videos ~24 GB, Fotos ~9 GB, Musik ~6 GB, Sounds ~5 GB, Overlays ~3 GB, Sticker ~1,5 GB (≈ 48 GB).
 * Dazu ~1,2 GB aus „Selbst erzeugen“ (816 Übergänge, 1.050 Hintergründe, 540 Looks).
 */
export const PLAN_50: Record<string, number> = Object.fromEntries([
  ...['natur', 'meer', 'stadt', 'weltraum', 'horror', 'hintergrund', 'greenscreen', 'cinematic', 'reisen', 'drohne', 'menschen', 'fahrzeuge', 'technik', 'sport', 'zeitlupe', 'zeitraffer', 'gaming'].map((s) => [`video-${s}`, 60]),
  ...['architektur', 'alltag', 'doku'].map((s) => [`video-${s}`, 20]),
  ['image-filmkorn', 300], ['image-licht', 500], ['image-doku', 500],
  ...['spannend', 'traurig', 'episch', 'chill', 'horror', 'lustig', 'elektronisch'].map((s) => [`music-${s}`, 190]),
  ...['whoosh', 'hit', 'impact', 'riser', 'ambience', 'horror', 'comedy', 'ui', 'natur', 'drop', 'explosion', 'film', 'gaming'].map((s) => [`sfx-${s}`, 1540]),
  ...['hintergrund', 'natur', 'textur', 'menschen', 'fahrzeuge', 'architektur', 'stadt', 'technik', 'gaming', 'abstrakt'].map((s) => [`image-${s}`, 2000]),
  ['image-sticker', 6000], ['image-overlay', 6000],
]);
export const GROUPS = ['Videos', 'Musik', 'Sounds', 'Bilder'] as const;
