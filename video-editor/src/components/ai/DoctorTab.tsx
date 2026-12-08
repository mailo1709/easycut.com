// Project Doctor: Projekt vor dem Export prüfen. Reparaturen erscheinen als Vorschau (übernehmen / verwerfen).
import { useEffect, useState } from 'react';
import { toast, useUI } from '../../store/uiStore';
import { useProject } from '../../store/projectStore';
import { stagePlan } from '../../store/planActions';
import { getAsset, loadAssets } from '../../engine/assets';
import { missingMedia } from '../../library/projectCheck';
import { measureLoudness, normalizeLoudness } from '../../audio/mixActions';
import { checkProject, applyFix, score, type DoctorCtx, type Issue, type FixId } from '../../ai/doctor';

const ICON = { fehler: '⛔', warnung: '⚠️', tipp: '💡' } as const;
const COLOR = { fehler: 'text-red-400', warnung: 'text-amber-300', tipp: 'text-sky-300' } as const;

async function buildCtx(withLoud: boolean): Promise<DoctorCtx> {
  const d = useProject.getState().project!.data;
  await loadAssets(d.clips.map((c) => c.assetId).filter(Boolean) as string[]);
  const missing = await missingMedia(d).catch(() => []);
  let loud: DoctorCtx['loud'];
  if (withLoud && d.clips.some((c) => c.assetId && getAsset(c.assetId)?.kind !== 'image')) loud = await measureLoudness(d).catch(() => undefined);
  return { source: (id) => { const a = getAsset(id); return a ? { kind: a.kind as any, duration: a.duration } : undefined; }, missing, loud };
}

export default function DoctorTab({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(true);
  const [res, setRes] = useState<{ issues: Issue[]; ctx: DoctorCtx } | null>(null);
  const safe = useUI((s) => s.safeZones);
  const run = async () => {
    setBusy(true);
    try { const ctx = await buildCtx(true); setRes({ issues: checkProject(useProject.getState().project!.data, ctx), ctx }); }
    catch (e: any) { toast(String(e?.message || e), 'error'); }
    finally { setBusy(false); }
  };
  useEffect(() => { run(); }, []);

  const fix = async (ids: FixId[], label: string) => {
    if (!res) return;
    try {
      const plan = await stagePlan(label, async () => {
        for (const f of ids) {
          if (f === 'loud') await normalizeLoudness(-14);
          else useProject.getState().commit((d) => applyFix(d, f, res.ctx));
        }
      });
      if (!plan) toast('Nichts zu ändern', 'ok'); else onClose();
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
  };

  if (busy && !res) return <div className="text-sm text-slate-400" data-testid="doc-busy">Projekt wird geprüft … (Ton wird gemessen)</div>;
  if (!res) return null;
  const sc = score(res.issues);
  const fixable = [...new Set(res.issues.map((i) => i.fix).filter(Boolean))] as FixId[];
  return (
    <div className="flex flex-col gap-3" data-testid="ki-doctor">
      <div className="flex items-center gap-3">
        <div className={`text-3xl font-bold ${sc >= 90 ? 'text-emerald-400' : sc >= 60 ? 'text-amber-300' : 'text-red-400'}`} data-testid="doc-score">{sc}</div>
        <div className="text-sm text-slate-300 flex-1">
          {res.issues.length ? `${res.issues.filter((i) => i.level === 'fehler').length} Fehler, ${res.issues.filter((i) => i.level === 'warnung').length} Warnungen, ${res.issues.filter((i) => i.level === 'tipp').length} Tipps` : 'Alles in Ordnung – bereit zum Export.'}
          {res.ctx.loud && Number.isFinite(res.ctx.loud.lufs) && <div className="text-xs text-slate-400">Lautheit {res.ctx.loud.lufs.toFixed(1)} LUFS · Spitze {res.ctx.loud.peak.toFixed(1)} dBFS</div>}
        </div>
        <button className="opt !min-h-[36px]" disabled={busy} onClick={run} data-testid="doc-rerun">{busy ? '…' : '↻ Neu prüfen'}</button>
      </div>
      {res.issues.map((i) => (
        <div key={i.id} className="panel p-2.5 flex items-start gap-2" data-testid={`doc-issue-${i.id}`} data-level={i.level}>
          <span className="text-lg leading-6">{ICON[i.level]}</span>
          <div className="flex-1 min-w-0">
            <div className={`text-sm font-semibold ${COLOR[i.level]}`}>{i.title}</div>
            <div className="text-xs text-slate-400">{i.detail}</div>
          </div>
          {i.fix && <button className="opt !min-h-[36px] !text-xs shrink-0" disabled={busy} onClick={() => fix([i.fix!], i.fixLabel ?? 'Reparieren')} data-testid={`doc-fix-${i.id}`}>{i.fixLabel ?? 'Reparieren'}</button>}
        </div>
      ))}
      {fixable.length > 1 && <button className="opt-on" disabled={busy} onClick={() => fix(fixable, 'Projekt-Check: alles reparieren')} data-testid="doc-fix-all">Alles reparieren ({fixable.length}) – erst als Vorschau</button>}
      <div className="panel p-2.5 flex flex-col gap-1.5">
        <div className="text-sm font-semibold">📱 So sieht es auf TikTok aus</div>
        <p className="text-xs text-slate-400">Blendet in der Vorschau ein, wo die TikTok-Oberfläche (Knöpfe rechts, Beschreibung unten, Reiter oben) dein Video verdeckt. Wird nicht exportiert.</p>
        <button className={safe ? 'opt-on' : 'opt'} onClick={() => { useUI.getState().setSafeZones(!safe); if (!safe) onClose(); }} data-testid="doc-safezones">{safe ? 'Sicherheitsbereiche ausblenden' : 'Sicherheitsbereiche (TikTok/Instagram/YouTube) in der Vorschau zeigen'}</button>
      </div>
      <p className="text-[11px] text-slate-500">Geprüft wird nur, was sich sicher messen lässt (Dateien, Lücken, Längen, Textgröße und -position, Lautheit). Ob ein Video „gut ankommt“, kann die App nicht vorhersagen.</p>
    </div>
  );
}
