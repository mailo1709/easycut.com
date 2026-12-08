// Bild-KI (CLIP, 8-bit, ≈ 150 MB): erkennt, was auf Bildern/Videos zu sehen ist → Stichwörter.
// Einmal im Download-Center laden; liegt dann im Datei-Speicher der App (OPFS), dort liest der Worker.
import { modelSize, downloadModelFile, saveModelFile, deleteModelFile } from '../ai/modelFiles';
export const CLIP_ID = 'Xenova/clip-vit-base-patch32';
export const CLIP_CACHE = 'transformers-cache';
export const CLIP_FILES = ['config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model_quantized.onnx'];
export const CLIP_MB = 152;
export const clipUrl = (f: string) => `https://huggingface.co/${CLIP_ID}/resolve/main/${f}`;

export async function clipStatus(): Promise<{ ready: boolean; bytes: number }> {
  let bytes = 0;
  for (const f of CLIP_FILES) {
    const n = await modelSize(clipUrl(f), CLIP_CACHE);
    if (!n) return { ready: false, bytes: 0 };
    bytes += n;
  }
  return { ready: true, bytes };
}

/** Lädt die Dateien stückweise in den Datei-Speicher (nicht in den Browser-Cache – Safari bricht dort bei großen Dateien ab) */
export async function downloadClip(onProgress: (done: number, total: number, file: string) => void, signal?: AbortSignal) {
  let done = 0;
  for (const f of CLIP_FILES) {
    const url = clipUrl(f);
    if (await modelSize(url, CLIP_CACHE)) continue;
    await downloadModelFile(url, (n) => { done += n; onProgress(done, CLIP_MB * 1e6, f); }, signal);
  }
}

export async function importClipZip(file: File): Promise<number> {
  const { unzipSync } = await import('fflate');
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  let n = 0;
  for (const f of CLIP_FILES) {
    const key = Object.keys(files).find((k) => k.endsWith(f));
    if (!key) continue;
    await saveModelFile(clipUrl(f), files[key]);
    n++;
  }
  return n;
}

export async function deleteClip() {
  for (const f of CLIP_FILES) await deleteModelFile(clipUrl(f), CLIP_CACHE);
}

/** Was die Bild-KI erkennen soll: englische Beschreibung → deutsches Stichwort */
export const LABELS: [string, string][] = [
  ['the open sea or ocean', 'meer'], ['waves and water', 'wellen'], ['a large cruise ship', 'schiff'], ['the deck of a ship', 'deck'],
  ['a harbor with boats', 'hafen'], ['a sandy beach', 'strand'], ['a tropical island with palm trees', 'insel'], ['a sunset or sunrise', 'sonnenuntergang'],
  ['a blue sky with clouds', 'himmel'], ['a city street with buildings', 'stadt'], ['an old town with historic buildings', 'altstadt'], ['food on a plate', 'essen'],
  ['a buffet with lots of food', 'buffet'], ['a restaurant', 'restaurant'], ['a swimming pool', 'pool'], ['people dancing at a party', 'party'],
  ['a bar with cocktails', 'bar'], ['a show on a stage', 'show'], ['the night with lights', 'nacht'], ['mountains and landscape', 'berge'],
  ['a forest or green nature', 'natur'], ['a group of people', 'menschen'], ['a selfie of a person', 'selfie'], ['a child playing', 'kinder'],
  ['an aerial drone view', 'drohne'], ['dolphins or fish in the water', 'tiere'], ['a bird', 'vogel'], ['a hotel room or cabin', 'kabine'],
  ['a car or bus or vehicle', 'fahrzeuge'], ['sports or fitness', 'sport'], ['a shopping street with shops', 'shopping'], ['a church or monument', 'sehenswürdigkeit'],
];
