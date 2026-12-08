import { useEffect, useRef, useState } from 'react';
import { generate, stopGenerate, type LlmResult } from '../ai/llm';
import { llmStatus, llmSupport } from '../ai/llmModel';
import type { ChatMsg } from '../ai/llmPrompts';
import { toast } from '../store/uiStore';

/** Gemeinsamer Ablauf: prüfen, ob das Modell da ist → schreiben (live) → Ergebnis */
export function useLlmRun() {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<LlmResult | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; if (running) stopGenerate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (messages: ChatMsg[], maxTokens: number, vary = false): Promise<LlmResult | null> => {
    const mocked = typeof (globalThis as any).__llmMock === 'function'; // nur Tests
    if (!mocked && !(await llmStatus()).ready) {
      toast('Erst die Sprach-KI laden: Download-Center → „🧠 Sprach-KI“ (~1,2 GB, einmalig, im WLAN)', 'info');
      return null;
    }
    if (!mocked && !(globalThis as any).__llmForce) {
      const sup = await llmSupport();
      if (!sup.ok) { toast('Sprach-KI geht auf diesem Gerät nicht: ' + sup.why, 'error'); return null; }
    }
    setText(''); setResult(null); setRunning(true); setStatus('Sprach-KI startet …');
    try {
      const r = await generate(messages, { maxTokens, vary, onText: (t) => { if (alive.current) { setText(t); setStatus(null); } }, onStatus: (s) => alive.current && setStatus(s) });
      if (alive.current) { setResult(r); setText(r.text); }
      return r;
    } catch (e: any) { toast('Sprach-KI: ' + e.message, 'error'); return null; }
    finally { if (alive.current) { setRunning(false); setStatus(null); } }
  };
  const reset = () => { setText(''); setResult(null); };
  return { text, status, running, result, run, reset };
}

/** Live-Anzeige während die KI schreibt */
export function AiLive({ ai, testid }: { ai: ReturnType<typeof useLlmRun>; testid: string }) {
  if (!ai.running && !ai.result) return null;
  return (
    <div className="rounded-lg border border-accent/50 bg-accent/5 p-2 flex flex-col gap-1.5 text-sm" data-testid={testid}>
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <span className="flex-1">{ai.running ? (ai.status ?? 'KI schreibt …') : `🧠 KI-Entwurf · ${ai.result!.secs.toFixed(0)} s · ${ai.result!.device === 'webgpu' ? 'Grafikchip' : 'Prozessor'} – bitte prüfen`}</span>
        {ai.running && <button className="opt !min-h-[32px] !text-xs" onClick={() => stopGenerate()} data-testid={`${testid}-stop`}>Stopp</button>}
      </div>
      {ai.text && <div className="whitespace-pre-wrap text-slate-200 max-h-64 overflow-y-auto">{ai.text}</div>}
    </div>
  );
}
