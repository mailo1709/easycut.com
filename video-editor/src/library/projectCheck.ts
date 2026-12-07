// Fehlende Medien eines Projekts finden (Eintrag gelöscht oder Datei von iOS entfernt)
import { db } from '../db/db';
import { readFile } from '../storage/files';
import type { ProjectData } from '../types';

export interface MissingMedia { assetId: string; title: string; clips: number; reason: 'eintrag' | 'datei' }

export async function missingMedia(d: ProjectData): Promise<MissingMedia[]> {
  const uses = new Map<string, number>();
  for (const c of d.clips) if (c.assetId) uses.set(c.assetId, (uses.get(c.assetId) ?? 0) + 1);
  const out: MissingMedia[] = [];
  for (const [id, n] of uses) {
    const a = await db.assets.get(id);
    if (!a) { out.push({ assetId: id, title: '(gelöschtes Medium)', clips: n, reason: 'eintrag' }); continue; }
    const ok = await readFile(a.path).then((b) => b.size > 0).catch(() => false);
    if (!ok) out.push({ assetId: id, title: a.title, clips: n, reason: 'datei' });
  }
  return out;
}

export const PROJECT_STATUS = [
  { id: 'idee', label: 'Idee', color: '#94a3b8' },
  { id: 'skript', label: 'Skript', color: '#a78bfa' },
  { id: 'aufnahme', label: 'Aufnahme', color: '#f472b6' },
  { id: 'schnitt', label: 'Schnitt', color: '#f59e0b' },
  { id: 'kontrolle', label: 'Kontrolle', color: '#34d399' },
  { id: 'geplant', label: 'Geplant', color: '#60a5fa' },
  { id: 'gepostet', label: 'Veröffentlicht', color: '#22d3ee' },
  { id: 'analyse', label: 'Analyse', color: '#e2e8f0' },
] as const;
/** Ältere Stände (vor C1): „In Arbeit“ → Schnitt, „Fertig“ → Kontrolle */
const LEGACY: Record<string, string> = { arbeit: 'schnitt', fertig: 'kontrolle' };
export const statusOf = (s?: string) => PROJECT_STATUS.find((x) => x.id === (s && LEGACY[s] ? LEGACY[s] : s));
export type ProjectStatus = (typeof PROJECT_STATUS)[number]['id'];
