// Format-Fabrik: mehrere Formate auf einmal – Ausschnitt folgt der Person, Texte in sichere Zonen, Export nacheinander
import { useEffect, useRef, useState } from 'react';
import { addLog, type BitrateMode } from '../../export/exportCenter';
import { useProject, saveNow, projectDuration } from '../../store/projectStore';
import { exportProject, exportDims } from '../../export/exporter';
import { FACTORY_FORMATS, canReframe, type FactoryFormat } from '../../export/formatFactoryCore';
import { analyzePeople, buildVariant } from '../../export/formatFactory';
import type { Center } from '../../export/formatFactoryCore';
import { stagePlan } from '../../store/planActions';
import { writeFile } from '../../storage/files';
import { fmtBytes } from '../../storage/persist';
import { toast } from '../../store/uiStore';
import { requestStill } from '../../engine/player';

type Done = { f: FactoryFormat; blob: Blob; url: string; reframed: number; texts: number; seconds: number; same?: string };

export default function FormatFactory({ short, fps, codec, bitrateMode, bitrateFor, onBusy, onPreview }: {
  short: number; fps: number; codec: 'h264' | 'hevc'; bitrateMode?: BitrateMode;
  bitrateFor: (W: number, H: number) => number;
  onBusy: (b: boolean) => void;
  onPreview: () => void;
}) {
  const project = useProject((s) => s.project)!;
  const d = project.data;
  const sameShape = (f: FactoryFormat) => Math.abs(f.w / f.h - d.width / d.height) < 0.02;
  // Vorschau nur, wenn sich etwas ändert: anderes Format oder eigene Sicherheitszone (Hochformat)
  const canPreview = (f: FactoryFormat) => !sameShape(f) || !!f.safe;
  const [sel, setSel] = useState<string[]>(() => ['tiktok', 'reels', 'shorts', '16:9']);
  const [follow, setFollow] = useState(true);
  const [safeText, setSafeText] = useState(true);
  const [busy, setBusy] = useState<{ p: number; label: string } | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const abort = useRef<AbortController | null>(null);
  const cache = useRef<Map<string, Center[]> | null>(null);
  useEffect(() => () => done.forEach((x) => URL.revokeObjectURL(x.url)), [done]);
  const movable = d.clips.filter(canReframe).length;

  const people = async (signal?: AbortSignal) => {
    if (!follow) return new Map<string, Center[]>();
    if (!cache.current) cache.current = await analyzePeople(d, (p, label) => setBusy({ p: p * 0.3, label }), signal);
    return cache.current;
  };

  const preview = async (f: FactoryFormat) => {
    setBusy({ p: 0, label: 'Suche Personen im Bild …' });
    try {
      const centers = await people();
      const v = buildVariant(d, f, { follow, safeText }, centers);
      const plan = await stagePlan(`Format ${f.label}${v.reframed ? ` · ${v.reframed} Clip(s) folgen der Person` : ''}${v.texts ? ` · ${v.texts} Text(e) verschoben` : ''}`, async () => {
        useProject.getState().commit((x) => { Object.assign(x, JSON.parse(JSON.stringify(v.data))); });
      });
      if (plan) { toast(`Vorschau ${f.label}: oben „Übernehmen“, „Als neue Version“ oder „Verwerfen“`, 'ok'); onPreview(); }
      else toast('Dieses Format hat das Projekt schon', 'error');
    } catch (e: any) { toast(String(e?.message ?? e), 'error'); }
    finally { setBusy(null); }
  };

  const runAll = async () => {
    const list = FACTORY_FORMATS.filter((f) => sel.includes(f.id));
    if (!list.length) return;
    abort.current = new AbortController();
    const signal = abort.current.signal;
    onBusy(true); setDone([]);
    await saveNow();
    let wake: any = null;
    try { wake = await (navigator as any).wakeLock?.request('screen'); } catch {}
    const out: Done[] = [];
    try {
      const centers = await people(signal);
      const rendered = new Map<string, Done>();
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        const v = buildVariant(d, f, { follow, safeText }, centers);
        // Gleiches Ergebnis wie ein schon gerendertes Format (z. B. TikTok = Shorts ohne Texte) → nicht nochmal rechnen
        const key = JSON.stringify(v.data);
        const twin = rendered.get(key);
        if (twin) {
          out.push({ ...twin, f, url: URL.createObjectURL(twin.blob), reframed: v.reframed, texts: v.texts, seconds: 0, same: twin.f.label });
          setDone([...out]);
          continue;
        }
        const { W, H } = exportDims(f.w, f.h, short);
        const base = 0.3 + (0.7 * i) / list.length, span = 0.7 / list.length;
        const br = bitrateFor(W, H) * (codec === 'hevc' ? 0.6 : 1);
        const r = await exportProject({ ...project, data: v.data }, {
          bitrate: br, short, fps, codec, bitrateMode, signal,
          onProgress: (p, label) => setBusy({ p: base + p * span, label: `${f.label} (${i + 1}/${list.length}): ${label}` }),
        });
        const name = `${project.name.replace(/[^\wäöüÄÖÜß -]+/g, '').trim() || 'video'} ${f.label} ${f.hint.replace(':', 'x')}.mp4`;
        writeFile(`exports/${name}`, r.blob).catch(() => {});
        addLog({ project: project.name, kind: 'format', ok: true, W, H, fps, codec, mode: bitrateMode ?? 'variable', bitrate: br, seconds: r.seconds, duration: projectDuration(v.data), bytes: r.blob.size, method: r.method, file: `exports/${name}` });
        const item = { f, blob: r.blob, url: URL.createObjectURL(r.blob), reframed: v.reframed, texts: v.texts, seconds: r.seconds };
        rendered.set(key, item);
        out.push(item);
        setDone([...out]);
      }
      toast(`${out.length} Formate fertig`, 'ok');
    } catch (e: any) {
      if (e?.name === 'AbortError') toast(`Abgebrochen – ${out.length} Format(e) fertig`);
      else { toast('Format-Fabrik: ' + String(e?.message ?? e), 'error'); addLog({ project: project.name, kind: 'format', ok: false, error: String(e?.message ?? e) }); }
    } finally {
      wake?.release?.().catch?.(() => {});
      setBusy(null); onBusy(false); requestStill();
    }
  };

  const save = async (x: Done) => {
    const name = `${project.name.replace(/[^\wäöüÄÖÜß -]+/g, '').trim() || 'video'} ${x.f.label} ${x.f.hint.replace(':', 'x')}.mp4`;
    const file = new File([x.blob], name, { type: 'video/mp4' });
    try { if ((navigator as any).canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e: any) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = x.url; a.download = name; a.click();
  };

  return (
    <details open className="rounded-xl bg-ink-900 px-3 py-2" data-testid="format-factory">
      <summary className="text-sm cursor-pointer">🏭 <b>Alle Plattformen auf einmal</b> <span className="text-slate-400 text-xs">– TikTok, Reels, Shorts, YouTube …</span></summary>
      <div className="flex flex-col gap-2.5 pt-2">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {FACTORY_FORMATS.map((f) => {
            const on = sel.includes(f.id);
            return (
              <div key={f.id} className={`rounded-xl px-2.5 py-2 flex flex-col gap-1 ${on ? 'bg-accent/15 ring-1 ring-accent' : 'bg-ink-700'}`}>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4" checked={on} disabled={!!busy} onChange={() => setSel(on ? sel.filter((x) => x !== f.id) : [...sel, f.id])} data-testid={`ff-${f.id}`} /> <b>{f.label}</b>{sameShape(f) && <span className="text-[10px] text-slate-400">(jetzt {f.hint})</span>}</label>
                <span className="text-[11px] text-slate-400">{f.hint}</span>
                <button className="opt !min-h-[30px] !text-[11px]" disabled={!!busy || !canPreview(f)} onClick={() => preview(f)} data-testid={`ff-preview-${f.id}`}>👁 Ansehen</button>
              </div>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-5 h-5" checked={follow} disabled={!!busy} onChange={(e) => { setFollow(e.target.checked); }} data-testid="ff-follow" /> Ausschnitt folgt der Person <span className="text-[11px] text-slate-500">({movable} Clip(s) möglich)</span></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-5 h-5" checked={safeText} disabled={!!busy} onChange={(e) => setSafeText(e.target.checked)} data-testid="ff-safetext" /> Texte in die sicheren Zonen (Hochformate)</label>
        {busy ? (
          <div className="flex flex-col gap-1.5" data-testid="ff-progress">
            <div className="text-xs">{busy.label}</div>
            <div className="h-2.5 rounded bg-ink-950 overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${busy.p * 100}%` }} /></div>
            {abort.current && <button className="btn !py-2" onClick={() => abort.current?.abort()}>Abbrechen</button>}
          </div>
        ) : (
          <button className="btn-primary !py-3" disabled={!sel.length} onClick={runAll} data-testid="ff-run">{sel.length} Format(e) nacheinander exportieren</button>
        )}
        {done.length > 0 && (
          <div className="flex flex-col gap-1.5" data-testid="ff-done">
            {done.map((x) => (
              <div key={x.f.id} className="flex items-center gap-2 text-xs rounded-lg bg-ink-800 px-2 py-1.5" data-testid="ff-result">
                <video src={x.url} muted playsInline className="w-12 bg-black rounded" style={{ aspectRatio: `${x.f.w}/${x.f.h}` }} />
                <span className="flex-1 min-w-0"><b>{x.f.label}</b> · {fmtBytes(x.blob.size)} · {x.same ? `gleich wie ${x.same}` : `${Math.round(x.seconds)} s`}{x.reframed ? ` · ${x.reframed}× Person verfolgt` : ''}{x.texts ? ` · ${x.texts} Text(e) verschoben` : ''}</span>
                <button className="opt !min-h-[32px] !text-xs" onClick={() => save(x)} data-testid={`ff-save-${x.f.id}`}>📲 Sichern</button>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-500">Dein Projekt bleibt unverändert – jedes Format ist eine Kopie nur für den Export. „👁 Ansehen“ zeigt das Format im Editor; dort kannst du es übernehmen, als neue Version speichern oder verwerfen. Die Personensuche läuft auf dem Gerät (ohne Internet) und verschiebt nur Clips ohne eigene Bewegung.</p>
      </div>
    </details>
  );
}
