// Statistik: Importe speichern/löschen (lokale Datenbank)
import { db } from '../db/db';
import { uid } from '../types';
import type { StatImport, StatRow } from './statsCore';

export async function saveImport(name: string, platform: StatImport['platform'], kind: StatImport['kind'], rows: Omit<StatRow, 'importId'>[]) {
  const id = uid();
  const metrics = [...new Set(rows.flatMap((r) => Object.keys(r.metrics)))];
  await db.transaction('rw', db.stats, db.statImports, async () => {
    await db.statImports.put({ id, name, platform, kind, at: Date.now(), rows: rows.length, metrics });
    // gleiche Tage/Beiträge: neuere Datei gewinnt, Kennzahlen werden zusammengeführt
    const old = await db.stats.bulkGet(rows.map((r) => r.id));
    await db.stats.bulkPut(rows.map((r, i) => ({ ...r, metrics: { ...(old[i]?.metrics ?? {}), ...r.metrics }, importId: id })));
  });
  return id;
}

export async function deleteImport(id: string) {
  await db.transaction('rw', db.stats, db.statImports, async () => {
    await db.stats.where('importId').equals(id).delete();
    await db.statImports.delete(id);
  });
}
