import type { MediaProfile } from '../ai/director';
import Dexie, { type Table } from 'dexie';
import type { Asset, Project, ProjectVersion } from '../types';
import { tokenize } from '../library/tokenize';
import type { PlannedPost } from '../planner/plannerCore';

export interface BlobRow { path: string; blob: Blob }
export interface PackRow { id: string; name: string; importedAt: number; count: number; bytes?: number; source?: 'zip' | 'download' | 'demo' | 'user' | 'generator' }
export interface PeaksRow { id: string; peaks: number[] }
export interface SettingRow { key: string; value: unknown }
/** „Meine Sachen“: eigene Animationen, Presets und Vorlagen (Sequenzen/ganze Projekte) */
export interface UserItemRow { id: string; kind: 'animation' | 'preset' | 'template' | 'textstyle'; name: string; createdAt: number; data: any }
/** Download-Center: ein Eintrag pro Datei in der Warteschlange */
export interface DlItemRow {
  key: string; // z. B. "pixabay:v:123" – verhindert doppelte Downloads
  pkg: string;
  status: 'queued' | 'active' | 'done' | 'failed' | 'dup' | 'skipped';
  url: string;
  meta: Record<string, any>;
  bytes?: number;
  expectedBytes?: number;
  attempts: number;
  error?: string;
  hash?: string;
  addedAt: number;
}

class easyCutDB extends Dexie {
  assets!: Table<Asset, string>;
  projects!: Table<Project, string>;
  /** Nur genutzt, wenn OPFS nicht verfügbar ist (z. B. privater Modus) */
  blobs!: Table<BlobRow, string>;
  packs!: Table<PackRow, string>;
  /** Waveforms getrennt gespeichert, damit Listen mit 30.000 Einträgen leicht bleiben */
  peaks!: Table<PeaksRow, string>;
  settings!: Table<SettingRow, string>;
  dlItems!: Table<DlItemRow, string>;
  /** Automatische Sicherungsstände je Projekt (Wiederherstellung) */
  versions!: Table<ProjectVersion, number>;
  userItems!: Table<UserItemRow, string>;
  /** Posting-Planer */
  posts!: Table<PlannedPost, string>;
  /** KI-Regie: zwischengespeicherte Analysen je Medium */
  aiProfiles!: Table<{ assetId: string; v: number; profile: MediaProfile; at: number }, string>;
  embeds!: Table<{ assetId: string; v: number[]; model: string; at: number }, string>;
  /** Creator-Workspace: Ideen, Aufgaben, Einnahmen, Kooperationen (nur auf dem Gerät) */
  work!: Table<import('../workspace/workspaceCore').WorkItem, string>;
  /** Statistik per Import (C2): eigene Export-Dateien */
  stats!: Table<import('../stats/statsCore').StatRow, string>;
  statImports!: Table<import('../stats/statsCore').StatImport, string>;
  memory!: Table<{ id: string; stats?: import('../ai/memory').Stats; at: number; enabled?: boolean; removed?: Record<string, string[]> }, string>;
  constructor() {
    super('seacut');
    this.version(1).stores({
      assets: 'id, category, [category+sub], favorite, pack, createdAt',
      projects: 'id, updatedAt',
      blobs: 'path',
      packs: 'id',
    });
    // v2: Such-Index (Wörter), Sortierung nach Titel, BPM/Dauer, Waveforms ausgelagert, Download-Center
    this.version(2)
      .stores({
        assets: 'id, category, [category+sub], [category+title], [category+sub+title], *words, favorite, pack, createdAt, bpm, duration',
        peaks: 'id',
        settings: 'key',
        dlItems: 'key, [pkg+status], status, hash, addedAt',
      })
      .upgrade(async (tx) => {
        const peaks = tx.table('peaks');
        await tx.table('assets').toCollection().modify((a: any) => {
          if (a.peaks) { peaks.put({ id: a.id, peaks: a.peaks }); delete a.peaks; }
          a.words = tokenize([a.title, a.sub, a.author, ...(a.tags || [])].join(' '));
        });
      });
    this.version(3).stores({ versions: '++id, projectId, [projectId+at]' });
    this.version(4).stores({ userItems: 'id, kind, createdAt' });
    // v5: eigene Ordner für Medien (ein Medium kann in mehreren Ordnern liegen)
    this.version(5).stores({ assets: 'id, category, [category+sub], [category+title], [category+sub+title], *words, favorite, pack, createdAt, bpm, duration, *folders' });
    // v6: Posting-Planer
    this.version(6).stores({ posts: 'id, at, status' });
    // v7: KI-Regie-Analysen (nur Messwerte, keine Mediendaten)
    this.version(7).stores({ aiProfiles: 'assetId' });
    // v8: Bild-KI-Fingerabdrücke (512 Zahlen je Medium) für die Satzsuche – keine Bilddaten
    this.version(8).stores({ embeds: 'assetId' });
    // v9: Creator Memory (Vorlieben je Projekt + Einstellungen, nur auf dem Gerät)
    this.version(9).stores({ memory: 'id' });
    // v10: Creator-Workspace (C1)
    this.version(10).stores({ work: 'id, kind, createdAt' });
    // v11: Statistik per Import (C2)
    this.version(11).stores({ stats: 'id, platform, kind, date, importId', statImports: 'id, at' });
  }
}

export const db = new easyCutDB();

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const r = await db.settings.get(key);
  return r ? (r.value as T) : fallback;
}
export const setSetting = (key: string, value: unknown) => db.settings.put({ key, value });
