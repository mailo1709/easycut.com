// Prompts + Auswertung für die lokale Sprach-KI (rein, testbar). Die KI liefert nur Entwürfe – alles bleibt frei änderbar.
export interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: string }
export interface PostDraft { title: string; caption: string; tags: string[] }

const PL: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook' };

/** Beschreibung für Post-Texte zusammenbauen (Projektname, eigener Text, Clip-Stichwörter) */
export function postPrompt(o: { name?: string; caption?: string; keywords?: string[]; platforms?: string[] }): ChatMsg[] {
  const bits: string[] = [];
  if (o.caption?.trim()) bits.push(`Beschreibung: ${o.caption.trim().slice(0, 400)}`);
  if (o.name?.trim()) bits.push(`Projektname: ${o.name.trim()}`);
  const kw = (o.keywords ?? []).filter(Boolean).slice(0, 12);
  if (kw.length) bits.push(`Im Video zu sehen: ${kw.join(', ')}`);
  const pl = (o.platforms ?? []).map((p) => PL[p] ?? p);
  if (pl.length) bits.push(`Plattform: ${pl.join(', ')}`);
  return [
    { role: 'system', content: 'Du schreibst Social-Media-Texte auf Deutsch. Antworte NUR in genau diesem Format, ohne weitere Sätze:\nTITEL: <kurzer Titel, max. 60 Zeichen>\nTEXT: <2 kurze Sätze mit 1-2 Emojis>\nHASHTAGS: <6 Hashtags, mit # und Leerzeichen getrennt>' },
    { role: 'user', content: `Video: ${bits.join('. ') || 'kurzes Video'}.` },
  ];
}

const strip = (s: string) => s.replace(/\*\*/g, '').replace(/^["„“”'\s]+|["„“”'\s]+$/g, '').trim();

/** Antwort im Format TITEL/TEXT/HASHTAGS auslesen – robust gegen Sternchen, Anführungszeichen und Hashtags im Text */
export function parsePost(out: string): PostDraft {
  const clean = out.replace(/\*\*/g, '');
  const field = (k: string) => new RegExp(`^\\s*${k}\\s*:\\s*([\\s\\S]*?)(?=^\\s*(?:TITEL|TEXT|HASHTAGS)\\s*:|$(?![\\s\\S]))`, 'mi').exec(clean)?.[1] ?? '';
  let title = strip(field('TITEL').split('\n')[0] ?? '');
  let caption = strip(field('TEXT'));
  const tagSrc = title || caption ? field('HASHTAGS') + ' ' + caption : clean;
  const tags = [...new Set([...tagSrc.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]))].slice(0, 10);
  caption = strip(caption.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]{2,}/g, ' '));
  if (!title && !caption) caption = strip(clean.replace(/#[\p{L}\p{N}_]+/gu, '')).slice(0, 300);
  if (title.length > 80) title = title.slice(0, 80).trim();
  return { title, caption, tags };
}

/** Sprechskript aus einer Idee */
export function scriptPrompt(o: { title: string; notes?: string; seconds?: number }): ChatMsg[] {
  const sec = o.seconds ?? 30;
  return [
    { role: 'system', content: 'Du bist Drehbuchautor für kurze Social-Media-Videos. Schreibe auf Deutsch, locker und gesprochen, in der Du-Form.' },
    { role: 'user', content: `Schreibe ein Sprechskript für ein ${sec}-Sekunden-Video. Idee: ${o.title.trim()}.${o.notes?.trim() ? ` Notizen: ${o.notes.trim().slice(0, 600)}.` : ''} Gliedere in: HOOK, HAUPTTEIL, SCHLUSS (mit Aufruf zum Folgen).` },
  ];
}

/** Skript aufräumen: Markdown-Sternchen/Überschriften weg, Wiederholungsschleifen kappen */
export function cleanScript(out: string): string {
  const lines = out.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').split('\n').map((l) => l.trimEnd());
  const seen = new Map<string, number>();
  const kept: string[] = [];
  for (const l of lines) {
    const k = l.trim().toLowerCase();
    if (k.length > 3) { const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); if (n > 1) continue; }
    kept.push(l);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
