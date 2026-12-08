// Lokale Sprach-KI (Qwen2.5 1.5B Instruct, 4-bit, ≈ 1,2 GB, Apache-2.0).
// Einmal im Download-Center laden; liegt dann im Datei-Speicher der App (OPFS). Danach offline.
import { modelSize, downloadModelFile, saveModelFile, deleteModelFile } from './modelFiles';
export const LLM_ID = 'onnx-community/Qwen2.5-1.5B-Instruct';
export const LLM_CACHE = 'transformers-cache';
export const LLM_DTYPE = 'q4f16';
export const LLM_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_q4f16.onnx'];
export const LLM_MB = 1230;
export const llmUrl = (f: string) => `https://huggingface.co/${LLM_ID}/resolve/main/${f}`;

/**
 * Kann dieses Gerät die Sprach-KI ausführen? Nötig ist WebGPU mit 16-bit-Shadern (iPad/iPhone ab iPadOS/iOS 26,
 * aktuelles Chrome/Edge am Computer). Ohne WebGPU wäre sie über den Prozessor extrem langsam und stürzt mit
 * dem 1,2-GB-Modell wegen Speichermangel ab – deshalb dann ehrlich „nicht geeignet“ statt eines Absturzes.
 */
export async function llmSupport(): Promise<{ ok: boolean; why: string }> {
  try {
    const gpu = (navigator as any).gpu;
    if (!gpu) return { ok: false, why: 'Dieser Browser hat kein WebGPU (nötig ab iPadOS 26 / Safari 26 oder aktuellem Chrome/Edge).' };
    const a = await gpu.requestAdapter();
    if (!a) return { ok: false, why: 'WebGPU ist da, aber kein Grafikchip verfügbar.' };
    if (!a.features?.has('shader-f16')) return { ok: false, why: 'Der Grafikchip kann keine 16-bit-Rechnung (shader-f16), die das Modell braucht.' };
    return { ok: true, why: 'Grafikchip (WebGPU) – geeignet' };
  } catch (e: any) { return { ok: false, why: 'WebGPU-Prüfung fehlgeschlagen: ' + (e?.message ?? e) }; }
}

export async function llmStatus(): Promise<{ ready: boolean; bytes: number }> {
  let bytes = 0;
  for (const f of LLM_FILES) {
    const n = await modelSize(llmUrl(f), LLM_CACHE);
    if (!n) return { ready: false, bytes: 0 };
    bytes += n;
  }
  return { ready: true, bytes };
}

/** Stückweise in den Datei-Speicher (OPFS) – Safaris Browser-Cache bricht bei 1,2 GB mit „Internal error“ ab */
export async function downloadLlm(onProgress: (done: number, total: number, file: string) => void, signal?: AbortSignal) {
  let done = 0;
  for (const f of LLM_FILES) {
    const url = llmUrl(f);
    if (await modelSize(url, LLM_CACHE)) continue;
    await downloadModelFile(url, (n) => { done += n; onProgress(done, LLM_MB * 1e6, f); }, signal);
  }
}

export async function importLlmZip(file: File): Promise<number> {
  const { unzipSync } = await import('fflate');
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  let n = 0;
  for (const f of LLM_FILES) {
    const key = Object.keys(files).find((k) => k.endsWith(f));
    if (!key) continue;
    await saveModelFile(llmUrl(f), files[key]);
    n++;
  }
  return n;
}

export async function deleteLlm() {
  for (const f of LLM_FILES) await deleteModelFile(llmUrl(f), LLM_CACHE);
}
