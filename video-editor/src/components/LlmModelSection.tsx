import { useEffect, useRef, useState } from 'react';
import { llmStatus, llmSupport, downloadLlm, importLlmZip, deleteLlm, LLM_MB, LLM_FILES } from '../ai/llmModel';
import { fmtBytes } from '../storage/persist';
import { toast } from '../store/uiStore';

/** Lokale Sprach-KI im Download-Center */
export default function LlmModelSection() {
  const [st, setSt] = useState<{ ready: boolean; bytes: number } | null>(null);
  const [prog, setProg] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [sup, setSup] = useState<{ ok: boolean; why: string } | null>(null);
  const refresh = () => llmStatus().then(setSt);
  useEffect(() => { refresh(); llmSupport().then(setSup); }, []);
  return (
    <div className="panel p-3 flex flex-col gap-2" data-testid="llm-section">
      <div className="flex justify-between items-center gap-2 text-sm">
        <span>🧠 <b>Sprach-KI</b> (Qwen 2.5, ~{fmtBytes(LLM_MB * 1e6)}) – schreibt Post-Texte, Hashtags und Skript-Entwürfe</span>
        <span className={st?.ready ? 'text-ok shrink-0' : 'text-slate-400 shrink-0'} data-testid="llm-status">{st?.ready ? `✓ geladen (${fmtBytes(st.bytes)})` : 'nicht geladen'}</span>
      </div>
      {sup && <div className={`text-xs ${sup.ok ? 'text-ok' : 'text-warn'}`} data-testid="llm-support">{sup.ok ? '✓ ' : '⚠️ Dieses Gerät ist nicht geeignet: '}{sup.why}</div>}
      {prog && <div className="text-xs text-accent" data-testid="llm-progress">{prog}</div>}
      <div className="flex flex-wrap gap-1.5">
        {!st?.ready && !prog && <button className="opt-on" disabled={!navigator.onLine} data-testid="llm-download" onClick={async () => {
          if (sup && !sup.ok && !confirm('Dieses Gerät kann die Sprach-KI nicht ausführen (kein passendes WebGPU). Trotzdem 1,2 GB laden – z. B. um sie später per Datensicherung weiterzugeben?')) return;
          abort.current = new AbortController();
          setProg('Starte …');
          try { await downloadLlm((d, t, f) => setProg(`${f.split('/').pop()} · ${fmtBytes(d)} / ~${fmtBytes(t)}`), abort.current.signal); toast('Sprach-KI geladen – sie schreibt jetzt auch offline', 'ok'); }
          catch (e: any) { toast(e?.name === 'AbortError' ? 'Download abgebrochen' : 'Sprach-KI-Download: ' + e.message, e?.name === 'AbortError' ? 'info' : 'error'); }
          setProg(null); refresh();
        }}>⬇️ Laden (WLAN!)</button>}
        {prog && prog !== 'Importiere …' && <button className="opt" data-testid="llm-abort" onClick={() => abort.current?.abort()}>Abbrechen</button>}
        <button className="opt" disabled={!!prog} onClick={() => ref.current?.click()}>🗜️ Aus ZIP (PC-Downloader)</button>
        {st?.ready && <button className="opt" data-testid="llm-delete" onClick={async () => { await deleteLlm(); refresh(); }}>Löschen</button>}
      </div>
      <p className="text-[11px] text-slate-500">Optional. Nach dem Laden läuft sie komplett auf diesem Gerät, ohne Internet und ohne Konto. Sie liefert nur <b>Entwürfe</b>: kleine Modelle machen Fehler – bitte immer lesen und anpassen. Sie braucht den Grafikchip über WebGPU (iPad/iPhone ab iPadOS/iOS 26, aktuelles Chrome/Edge am Computer).</p>
      <input ref={ref} type="file" accept=".zip" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        setProg('Importiere …');
        try { const n = await importLlmZip(f); toast(`${n} Modelldateien übernommen`, n >= LLM_FILES.length ? 'ok' : 'error'); } catch (err: any) { toast(err.message, 'error'); }
        setProg(null); refresh();
      }} />
    </div>
  );
}
