// „Video aus einem Satz“: Die Sprach-KI schreibt aus dem Auftrag Titel, Stimmung und Szenen mit Bild-Suchwörtern.
// Daraus wird ein normaler Story-Plan – Material-Suche, Stimme, Untertitel, Musik und Schnitt übernehmen die
// vorhandenen Bausteine (Story Factory). Rein und testbar; alles bleibt danach frei änderbar.
import type { ChatMsg } from './llmPrompts';
import { planStory, type StoryPlan, type TopicId } from '../story/plan';

export type AutoMood = 'ruhig' | 'ausgewogen' | 'dynamisch' | 'spannend' | 'traurig' | 'lustig' | 'episch';
export interface AutoScene { text: string; search: string[] }
export interface AutoDraft { title: string; mood: AutoMood; scenes: AutoScene[] }
export interface AutoBrief { brief: string; seconds: number; material?: string; /** „Andere Version“: diese Fassung vermeiden */ avoid?: AutoDraft }

/** Musik-Stimmung (Mediathek-Unterart) je Video-Stimmung */
export const MUSIC_FOR: Record<AutoMood, string> = {
  ruhig: 'chill', ausgewogen: 'chill', dynamisch: 'elektronisch', spannend: 'spannend', traurig: 'traurig', lustig: 'lustig', episch: 'episch',
};
const MOODS = Object.keys(MUSIC_FOR) as AutoMood[];

/** Etwa 2,4 gesprochene Wörter pro Sekunde, eine Szene ≈ 5–7 s */
export const sceneCount = (seconds: number) => Math.max(2, Math.min(12, Math.round(seconds / 6)));

export function autoVideoPrompt(o: AutoBrief): ChatMsg[] {
  const n = sceneCount(o.seconds);
  const words = Math.round(o.seconds * 2.4);
  return [
    {
      role: 'system',
      content:
        'Du bist Regisseur für kurze Social-Media-Videos und schreibst auf Deutsch. Antworte NUR in genau diesem Format, ohne weitere Sätze:\n' +
        'TITEL: <kurzer Titel>\nSTIMMUNG: <eins von: ruhig, ausgewogen, dynamisch, spannend, traurig, lustig, episch>\n' +
        'SZENE: <Sprechtext, 1-2 kurze Sätze> | BILD: <3 Suchwörter für passendes Videomaterial, deutsch und englisch, mit Komma>\n' +
        '(SZENE-Zeile mehrmals). Erfinde keine Fakten, Zahlen oder Namen.',
    },
    {
      role: 'user',
      content: `Auftrag: ${o.brief.trim().slice(0, 500)}\n${o.material?.trim() ? `Material: ${o.material.trim().slice(0, 200)}\n` : ''}Länge: ${o.seconds} Sekunden, also ${n} Szenen mit zusammen etwa ${words} Wörtern.${o.avoid ? `\nSchreib eine ganz ANDERE Version als diese: anderer Titel, anderer Einstieg, andere Bilder. Vorher: „${o.avoid.title}“ – ${o.avoid.scenes.map((x) => x.text).join(' ').slice(0, 300)}` : ''}`,
    },
  ];
}

const clean = (s: string) => s.replace(/\*\*/g, '').replace(/^["„“”'\s\-–•\d.)]+|["„“”'\s]+$/g, '').trim();

/** Antwort auslesen – robust gegen Sternchen, Nummerierung, fehlende BILD-Angabe und Fließtext */
export function parseAutoVideo(out: string, fallbackTitle = ''): AutoDraft {
  const lines = out.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  let title = '';
  let mood: AutoMood = 'ausgewogen';
  const scenes: AutoScene[] = [];
  for (const raw of lines) {
    const l = raw.replace(/\*\*/g, '');
    const t = /^\s*titel\s*:\s*(.+)$/i.exec(l);
    if (t) { title = clean(t[1]); continue; }
    const m = /^\s*stimmung\s*:\s*(.+)$/i.exec(l);
    if (m) { const w = m[1].toLowerCase(); mood = MOODS.find((x) => w.includes(x)) ?? mood; continue; }
    const s = /^\s*(?:[-–•]\s*)?(?:\d+[.)]\s*)?szene\s*\d*\s*:\s*(.+)$/i.exec(l);
    if (s) {
      const [txt, bild] = s[1].split(/\|\s*bild\s*:/i);
      const text = clean(txt);
      const search = (bild ?? '').split(/[,;/]/).map((w) => clean(w).toLowerCase()).filter((w) => w.length > 1).slice(0, 6);
      if (text) scenes.push({ text, search });
    }
  }
  // Kein Format eingehalten: Fließtext in Sätze teilen, je 2 Sätze eine Szene
  if (!scenes.length) {
    const body = lines.filter((l) => !/^\s*(titel|stimmung)\s*:/i.test(l)).join(' ');
    const sent = body.split(/(?<=[.!?])\s+/).map(clean).filter((x) => x.length > 3);
    for (let i = 0; i < sent.length; i += 2) scenes.push({ text: sent.slice(i, i + 2).join(' '), search: [] });
  }
  return { title: title || fallbackTitle, mood, scenes: scenes.slice(0, 14) };
}

/** Einfache Suchwörter aus dem Material-Wunsch („Natur, Drohne, ruhig“) */
export const materialWords = (m?: string) => (m ?? '').toLowerCase().split(/[^a-zäöüß0-9]+/).filter((w) => w.length > 2).slice(0, 6);

/** Entwurf → Story-Plan: Szenen-Suchwörter = KI-Bildwörter + Material-Wunsch + Wörter aus dem Text */
export function draftToPlan(d: AutoDraft, o: Pick<AutoBrief, 'material'>, topic: TopicId = 'entdeckung'): StoryPlan {
  const script = d.scenes.map((s) => s.text).join('\n\n');
  const p = planStory(script, topic, d.title);
  const extra = materialWords(o.material);
  const music = MUSIC_FOR[d.mood];
  p.scenes = p.scenes.map((sc, i) => {
    const ai = d.scenes[i]?.search ?? [];
    return { ...sc, search: [...new Set([...ai, ...extra, ...sc.search])].slice(0, 10), mood: music };
  });
  return p;
}
