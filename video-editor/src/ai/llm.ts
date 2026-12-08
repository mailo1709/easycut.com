// Brücke zur lokalen Sprach-KI (Worker). Eine Anfrage nach der anderen.
import type { ChatMsg } from './llmPrompts';

let worker: Worker | null = null;
let busy = false;
const getWorker = () => (worker ??= new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' }));

export interface LlmResult { text: string; device: 'webgpu' | 'wasm'; secs: number; tokens: number; stopped: boolean }

/** Text erzeugen. onText bekommt den bisherigen Text (Live-Anzeige), onStatus Ladehinweise. */
export function generate(messages: ChatMsg[], o: { maxTokens?: number; vary?: boolean; onText?: (t: string) => void; onStatus?: (s: string) => void } = {}): Promise<LlmResult> {
  // Nur für automatische Tests ohne Grafikchip: feste Antwort statt Modell (in der App nie gesetzt)
  const mock = (globalThis as any).__llmMock as ((m: ChatMsg[]) => string) | undefined;
  if (typeof mock === 'function') { const text = mock(messages); o.onText?.(text); return Promise.resolve({ text, device: 'wasm', secs: 0, tokens: 0, stopped: false }); }
  if (busy) return Promise.reject(new Error('Die Sprach-KI schreibt gerade schon – kurz warten'));
  busy = true;
  const w = getWorker();
  return new Promise<LlmResult>((resolve, reject) => {
    const on = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'status') { o.onStatus?.(m.text); return; }
      if (m.type === 'token') { o.onText?.(m.text); return; }
      w.removeEventListener('message', on);
      busy = false;
      if (m.type === 'error') reject(new Error(m.message)); else resolve(m);
    };
    w.addEventListener('message', on);
    w.postMessage({ messages, maxTokens: o.maxTokens, vary: o.vary, force: (globalThis as any).__llmForce });
  });
}

export function stopGenerate() { worker?.postMessage({ kind: 'stop' }); }
export const llmBusy = () => busy;
