// Lokale Sprach-KI (Qwen2.5 1.5B Instruct, 4-bit, ≈ 1,2 GB, Apache-2.0).
// Einmal im Download-Center laden; liegt dann im Browser-Cache, wo transformers.js sucht. Danach offline.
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
  if (!('caches' in self)) return { ready: false, bytes: 0 };
  const c = await caches.open(LLM_CACHE);
  let bytes = 0;
  for (const f of LLM_FILES) {
    const r = await c.match(llmUrl(f));
    if (!r) return { ready: false, bytes: 0 };
    bytes += Number(r.headers.get('content-length')) || 0;
  }
  return { ready: true, bytes };
}

export async function downloadLlm(onProgress: (done: number, total: number, file: string) => void, signal?: AbortSignal) {
  const c = await caches.open(LLM_CACHE);
  let done = 0;
  for (const f of LLM_FILES) {
    const url = llmUrl(f);
    if (await c.match(url)) continue;
    const res = await fetch(url, { signal, credentials: 'omit' });
    if (!res.ok || !res.body) throw new Error(`${f}: HTTP ${res.status}`);
    // Direkt in den Cache streamen (kein 1,2-GB-Puffer im Arbeitsspeicher – wichtig fürs iPad)
    const size = res.headers.get('content-length');
    const counted = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, ctl) { done += chunk.length; onProgress(done, LLM_MB * 1e6, f); ctl.enqueue(chunk); } }));
    const headers: Record<string, string> = { 'content-type': f.endsWith('.json') ? 'application/json' : 'application/octet-stream' };
    if (size && !f.endsWith('.json')) headers['content-length'] = size; // JSON kommt evtl. komprimiert → Länge passt nicht
    await c.put(url, new Response(counted, { headers }));
  }
}

export async function importLlmZip(file: File): Promise<number> {
  const { unzipSync } = await import('fflate');
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const c = await caches.open(LLM_CACHE);
  let n = 0;
  for (const f of LLM_FILES) {
    const key = Object.keys(files).find((k) => k.endsWith(f));
    if (!key) continue;
    await c.put(llmUrl(f), new Response(new Blob([files[key] as BlobPart]), { headers: { 'content-length': String(files[key].length) } }));
    n++;
  }
  return n;
}

export async function deleteLlm() {
  const c = await caches.open(LLM_CACHE);
  for (const f of LLM_FILES) await c.delete(llmUrl(f));
}
