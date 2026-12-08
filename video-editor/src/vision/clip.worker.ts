/// <reference lib="webworker" />
// Bild-KI offline (CLIP über transformers.js). Holt nichts aus dem Netz: Modell aus dem Cache.
import { pipeline, env, RawImage } from '@huggingface/transformers';
import { opfsModelCache } from '../ai/modelFiles';
import ortWasm from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url';
import ortMjs from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import { CLIP_ID } from './clipModel';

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

let clf: any = null;
/** Fingerabdrücke (Embeddings) für Bilder und/oder Suchsätze – nutzt dasselbe Modell wie die Verschlagwortung */
async function embed(images: { px: Uint8ClampedArray; w: number; h: number }[], texts: string[]) {
  const { model, tokenizer, processor } = clf;
  const imgs = (images.length ? images : [{ px: new Uint8ClampedArray(224 * 224 * 4).fill(128), w: 224, h: 224 }]).map((im) => new RawImage(new Uint8ClampedArray(im.px), im.w, im.h, 4));
  const ti = tokenizer(texts.length ? texts : ['a photo'], { padding: true, truncation: true });
  const ii = await processor(imgs);
  const out = await model({ ...ti, ...ii });
  const rows = (t: any) => { const [n, d] = t.dims; const a = t.data as Float32Array; return Array.from({ length: n }, (_, i) => Array.from(a.subarray(i * d, (i + 1) * d))); };
  return { img: images.length ? rows(out.image_embeds) : [], txt: texts.length ? rows(out.text_embeds) : [] };
}

self.onmessage = async (e: MessageEvent) => {
  if (e.data?.kind === 'embed') {
    const post = (m: any) => (self as any).postMessage(m);
    try {
      if (!clf) { post({ type: 'status', text: 'Bild-KI wird geladen …', p: 0 }); clf = await pipeline('zero-shot-image-classification', CLIP_ID, { dtype: 'q8', device: 'wasm' } as any); }
      post({ type: 'done', ...(await embed(e.data.images ?? [], e.data.texts ?? [])) });
    } catch (err: any) { post({ type: 'error', message: String(err?.message || err) }); }
    return;
  }
  const { images, labels } = e.data as { images: { id: string; px: Uint8ClampedArray; w: number; h: number }[]; labels: string[] };
  const post = (m: any) => (self as any).postMessage(m);
  try {
    if (!clf) { post({ type: 'status', text: 'Bild-KI wird geladen …', p: 0 }); clf = await pipeline('zero-shot-image-classification', CLIP_ID, { dtype: 'q8', device: 'wasm' } as any); }
    const out: { id: string; scores: { label: string; score: number }[] }[] = [];
    for (let i = 0; i < images.length; i++) {
      post({ type: 'status', text: `Bild ${i + 1}/${images.length} wird erkannt …`, p: i / images.length });
      const im = images[i];
      const img = new RawImage(new Uint8ClampedArray(im.px), im.w, im.h, 4);
      const r = await clf(img, labels, { hypothesis_template: 'a photo of {}' });
      out.push({ id: im.id, scores: r });
    }
    post({ type: 'done', out });
  } catch (err: any) { post({ type: 'error', message: String(err?.message || err) }); }
};
