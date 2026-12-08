// Stapelverarbeitung für ausgewählte Medien: technische Daten nachlesen (ältere Importe), Stichwörter, Proxys
import { db } from '../db/db';
import { readFile } from '../storage/files';
import { mediaInfo, describe } from './mediaInfo';
import { putAsset } from '../engine/assets';
import type { Asset } from '../types';

/** Liest fps/Codec/HDR/Log/Objektiv für Videos ohne `tech` nach. Liefert die Anzahl aktualisierter Medien. */
export async function batchMediaInfo(ids: string[], onP?: (done: number, total: number) => void): Promise<number> {
  const list = (await db.assets.bulkGet(ids)).filter((a): a is Asset => !!a && a.kind === 'video' && !a.tech);
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    onP?.(i, list.length);
    const a = list[i];
    try {
      const mi = await mediaInfo(await readFile(a.path));
      if (!mi) continue;
      const tech = { fps: mi.fps, codec: mi.codecLabel, hdr: mi.hdr, dolbyVision: mi.dolbyVision, logGuess: mi.logGuess, model: mi.model, lens: mi.lens, summary: describe(mi) };
      const tags = [...new Set([...a.tags, ...(mi.hdr || mi.dolbyVision ? ['hdr'] : []), ...(mi.logGuess ? ['log'] : []), ...(mi.prores ? ['prores'] : []), ...(mi.fps && mi.fps >= 100 ? ['zeitlupe'] : [])])];
      await db.assets.update(a.id, { tech, tags });
      putAsset({ ...a, tech, tags });
      n++;
    } catch { /* Datei fehlt oder unlesbar – überspringen */ }
  }
  onP?.(list.length, list.length);
  return n;
}
