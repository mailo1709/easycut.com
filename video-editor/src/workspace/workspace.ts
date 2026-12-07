// Creator-Workspace: Speichern in der lokalen Datenbank (Tabelle „work“)
import { db } from '../db/db';
import { uid } from '../types';
import { toast } from '../store/uiStore';
import { importMoneyCsv, moneyKey, type Money, type MoneyStatus, type WorkItem } from './workspaceCore';

type New<T extends WorkItem> = Omit<T, 'id' | 'createdAt'>;
export async function addItem<T extends WorkItem>(item: New<T>): Promise<T> {
  const row = { ...item, id: uid(), createdAt: Date.now() } as T;
  await db.work.put(row);
  return row;
}
export const updateItem = (id: string, patch: Partial<WorkItem>) => db.work.update(id, patch as any);
export const deleteItem = (id: string) => db.work.delete(id);

/** CSV einlesen, Doppelte überspringen, Ergebnis melden */
export async function importMoneyFile(file: File, defaultStatus: MoneyStatus) {
  const r = importMoneyCsv(await file.text(), defaultStatus);
  const have = new Set(((await db.work.where('kind').equals('money').toArray()) as Money[]).map(moneyKey));
  const fresh = r.rows.filter((m) => { const k = moneyKey(m); if (have.has(k)) return false; have.add(k); return true; });
  const dup = r.rows.length - fresh.length;
  const now = Date.now();
  await db.work.bulkPut(fresh.map((m, i) => ({ ...m, kind: 'money', id: uid(), createdAt: now + i }) as Money));
  const parts = [`${fresh.length} Einträge importiert`];
  if (dup) parts.push(`${dup} doppelt übersprungen`);
  if (r.skipped.length) parts.push(`${r.skipped.length} Zeilen übersprungen`);
  toast(parts.join(', '), fresh.length ? 'ok' : r.skipped.length ? 'error' : 'info');
  return { ...r, added: fresh.length, dup };
}
