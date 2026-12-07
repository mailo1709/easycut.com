// Warteschlange: mehrere Projekte nacheinander mit den aktuellen Einstellungen exportieren
import { useEffect, useRef, useState } from 'react';
import { db } from '../../db/db';
import { useProject, saveNow, projectDuration } from '../../store/projectStore';
import { exportProject, exportDims } from '../../export/exporter';
import { addLog, estimateBytes, type BitrateMode, type ExportCodec, type ProResProfile } from '../../export/exportCenter';
import { writeFile } from '../../storage/files';
import { emptyProjectData, type Project } from '../../types';
import { ensureLanes } from '../../timeline/tracks';
import { fmtBytes } from '../../storage/persist';
import { toast } from '../../store/uiStore';
import { requestStill } from '../../engine/player';

interface Done { id: string; name: string; blob?: Blob; url?: string; error?: string; ext: string; type: string }

export default function ExportQueue({ short, fps, codec, bitrateMode, prores, bitrateFor, onBusy, onLogged }: {
  short: number; fps: number; codec: ExportCodec; bitrateMode: BitrateMode; prores: ProResProfile;
  bitrateFor: (W: number, H: number) => number; onBusy: (b: boolean) => void; onLogged: () => void;
}) {
  const current = useProject((s) => s.project)!;
  const [projects, setProjects] = useState<Project[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState<{ p: number; label: string } | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    db.projects.toArray().then((l) => setProjects(l.filter((p) => !p.archived).sort((a, b) => b.updatedAt - a.updatedAt)));
  }, []);
  useEffect(() => () => done.forEach((d) => d.url && URL.revokeObjectURL(d.url)), [done]);
  const ext = codec === 'prores' ? 'mov' : 'mp4', type = codec === 'prores' ? 'video/quicktime' : 'video/mp4';

  const run = async () => {
    const ids = projects.filter((p) => sel.includes(p.id)).map((p) => p.id);
    if (!ids.length) return;
    abort.current = new AbortController();
    const signal = abort.current.signal;
    onBusy(true); setDone([]);
    await saveNow();
    let wake: any = null;
    try { wake = await (navigator as any).wakeLock?.request('screen'); } catch {}
    const out: Done[] = [];
    for (let i = 0; i < ids.length; i++) {
      // Immer den gespeicherten Stand laden (auch für das offene Projekt)
      const p = await db.projects.get(ids[i]);
      if (!p) continue;
      const data = { ...emptyProjectData(), ...p.data }; ensureLanes(data);
      const { W, H } = exportDims(data.width, data.height, short);
      const br = bitrateFor(W, H) * (codec === 'hevc' ? 0.6 : 1);
      const est = estimateBytes({ codec, bitrate: br, W, H, fps, seconds: projectDuration(data), prores });
      const safe = p.name.replace(/[^\wäöüÄÖÜß -]+/g, '').trim() || 'video';
      try {
        if (signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
        const r = await exportProject({ ...p, data }, {
          bitrate: br, short, fps, codec, bitrateMode, prores, signal,
          onProgress: (x, label) => setBusy({ p: (i + x) / ids.length, label: `${p.name} (${i + 1}/${ids.length}): ${label}` }),
        });
        const file = `exports/${safe}.${ext}`;
        writeFile(file, r.blob).catch(() => {});
        addLog({ project: p.name, kind: 'warteschlange', ok: true, W, H, fps, codec, mode: bitrateMode, bitrate: br, seconds: r.seconds, duration: projectDuration(data), bytes: r.blob.size, estimate: est, method: r.method, file });
        out.push({ id: p.id, name: `${safe}.${ext}`, blob: r.blob, url: URL.createObjectURL(r.blob), ext, type });
      } catch (e: any) {
        if (e?.name === 'AbortError') { toast(`Warteschlange abgebrochen – ${out.filter((d) => d.blob).length} fertig`); break; }
        addLog({ project: p.name, kind: 'warteschlange', ok: false, error: String(e?.message ?? e) });
        out.push({ id: p.id, name: p.name, error: String(e?.message ?? e), ext, type }); // nächstes Projekt trotzdem
      }
      setDone([...out]); onLogged();
    }
    wake?.release?.().catch?.(() => {});
    setBusy(null); onBusy(false); requestStill(); onLogged();
    if (!signal.aborted) toast(`Warteschlange fertig: ${out.filter((d) => d.blob).length} von ${ids.length}`, 'ok');
  };

  const save = async (x: Done) => {
    if (!x.blob) return;
    const file = new File([x.blob], x.name, { type: x.type });
    try { if ((navigator as any).canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: x.name }); return; } } catch (e: any) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = x.url!; a.download = x.name; a.click();
  };

  return (
    <details className="rounded-xl bg-ink-900 px-3 py-2" data-testid="export-queue">
      <summary className="text-sm cursor-pointer">📋 <b>Warteschlange</b> <span className="text-slate-400 text-xs">– mehrere Projekte nacheinander</span></summary>
      <div className="flex flex-col gap-2 pt-2">
        <div className="flex flex-col gap-1 max-h-48 overflow-y-auto scroll-thin">
          {projects.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="w-5 h-5" disabled={!!busy} checked={sel.includes(p.id)} data-testid={`eq-${p.id}`}
                onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} />
              <span className="flex-1 truncate">{p.name}{p.id === current.id ? ' (offen)' : ''}</span>
              <span className="text-[11px] text-slate-400">{p.data.width}×{p.data.height}</span>
            </label>
          ))}
        </div>
        {!busy ? (
          <button className="btn-primary !py-2.5" disabled={!sel.length} onClick={run} data-testid="eq-run">
            {sel.length ? `${sel.length} Projekt${sel.length > 1 ? 'e' : ''} nacheinander exportieren` : 'Projekte auswählen'}
          </button>
        ) : (
          <div className="flex flex-col gap-1.5" data-testid="eq-progress">
            <div className="text-xs">{busy.label}</div>
            <div className="h-2 rounded bg-ink-950 overflow-hidden"><div className="h-full bg-accent" style={{ width: `${busy.p * 100}%` }} /></div>
            <button className="btn !py-2" onClick={() => abort.current?.abort()} data-testid="eq-cancel">Abbrechen</button>
          </div>
        )}
        {done.length > 0 && (
          <div className="flex flex-col gap-1" data-testid="eq-done">
            {done.map((d) => (
              <div key={d.id} className="flex items-center gap-2 text-xs" data-testid="eq-result" data-url={d.url}>
                <span className="flex-1 truncate">{d.error ? `✗ ${d.name}: ${d.error}` : `✓ ${d.name} · ${fmtBytes(d.blob!.size)}`}</span>
                {d.blob && <button className="opt !min-h-[30px] !text-xs" onClick={() => save(d)} data-testid={`eq-save-${d.id}`}>📲 Sichern</button>}
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-500">Nutzt die Einstellungen oben (Auflösung, fps, Format, Qualität) für jedes Projekt in seinem eigenen Seitenverhältnis. Fertige Videos liegen auch im Ordner „exports“. Die App muss dabei offen bleiben.</p>
      </div>
    </details>
  );
}
