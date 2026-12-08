/// <reference lib="webworker" />
// Lokale Sprach-KI über transformers.js. Holt nichts aus dem Netz: Modell aus dem Cache.
// Nutzt WebGPU (schnell), wenn das Gerät es mit 16-bit-Shadern kann, sonst WebAssembly (langsam, aber überall).
import { pipeline, env, TextStreamer, InterruptableStoppingCriteria } from '@huggingface/transformers';
import { opfsModelCache } from './modelFiles';
import ortWasm from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url';
import ortMjs from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import { LLM_ID, LLM_DTYPE } from './llmModel';

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = false;
// Modelle liegen im Datei-Speicher (OPFS); ältere Installationen im Browser-Cache werden mitgefunden
(env as any).useCustomCache = true;
(env as any).customCache = opfsModelCache();
const origFetch = self.fetch.bind(self);
self.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(self.location.origin) && !url.startsWith('blob:') && !url.startsWith('data:')) return Promise.resolve(new Response('', { status: 404 }));
  return origFetch(input, init);
}) as typeof fetch;
const onnx = (env.backends as any).onnx;
onnx.wasm.wasmPaths = { wasm: new URL(ortWasm, self.location.href).href, mjs: new URL(ortMjs, self.location.href).href };
onnx.wasm.numThreads = 1;
onnx.wasm.proxy = false;

let gen: any = null;
let device: 'webgpu' | 'wasm' = 'wasm';
const stopper = new InterruptableStoppingCriteria();

async function pickDevice(force?: string): Promise<'webgpu' | 'wasm'> {
  if (force === 'wasm') return 'wasm'; // nur für Tests: Prozessor erzwingen
  try {
    const gpu = (self.navigator as any).gpu;
    const a = gpu && (await gpu.requestAdapter());
    if (a?.features?.has('shader-f16')) return 'webgpu';
  } catch { /* kein WebGPU */ }
  return 'wasm';
}

self.onmessage = async (e: MessageEvent) => {
  const post = (m: any) => (self as any).postMessage(m);
  if (e.data?.kind === 'stop') { stopper.interrupt(); return; }
  const { messages, maxTokens, force, vary } = e.data as { messages: { role: string; content: string }[]; maxTokens?: number; force?: string; vary?: boolean };
  stopper.reset();
  try {
    if (!gen) {
      device = await pickDevice(force);
      if (device === 'wasm' && force !== 'wasm') throw new Error('Dieses Gerät hat kein passendes WebGPU – die Sprach-KI braucht iPadOS 26 / Safari 26 oder neuer (bzw. aktuelles Chrome/Edge).');
      post({ type: 'status', text: `Sprach-KI wird geladen (${device === 'webgpu' ? 'Grafikchip' : 'Prozessor'}) …` });
      gen = await pipeline('text-generation', LLM_ID, { dtype: LLM_DTYPE, device } as any);
    }
    let text = '', n = 0;
    const t0 = performance.now();
    const streamer = new TextStreamer(gen.tokenizer, {
      skip_prompt: true, skip_special_tokens: true,
      callback_function: (t: string) => { text += t; n++; post({ type: 'token', text, n, device }); },
    });
    await gen(messages, { max_new_tokens: maxTokens ?? 160, ...(vary ? { do_sample: true, temperature: 0.85, top_p: 0.92 } : { do_sample: false }), repetition_penalty: 1.1, streamer, stopping_criteria: stopper });
    post({ type: 'done', text, device, secs: (performance.now() - t0) / 1000, tokens: n, stopped: stopper.interrupted });
  } catch (err: any) { post({ type: 'error', message: String(err?.message || err) }); }
};
