// Story Factory: wahre Geschichten → Skript → Produktionsplan → fertiges Video (offline)
import { useEffect, useMemo, useState } from 'react';
import { useProject } from '../../store/projectStore';
import { useUI, toast } from '../../store/uiStore';
import { haptic } from '../../ui/haptics';
import { getAsset, loadAssets } from '../../engine/assets';
import { useFileUrl } from '../../hooks/useFileUrl';
import { STORY_TOPICS, planStory, openSources, shoppingList, mainMood, estimate, type StoryPlan, type TopicId, type Scene } from '../../story/plan';
import { matchStoryMedia, produceStory, saveStory, storyToPrompter, type StoryRun } from '../../store/storyActions';
import { readyVoices, type Voice } from '../../tts/voices';
import { fmtTime } from '../format';
import { useLlmRun, AiLive } from '../AiDraftBox';
import { autoVideoPrompt, parseAutoVideo, draftToPlan, sceneCount, type AutoDraft } from '../../ai/autoVideo';

function Thumb({ id, on, onClick }: { id: string; on: boolean; onClick: () => void }) {
  const a = getAsset(id);
  const url = useFileUrl(a?.thumbPath ?? (a?.kind === 'image' ? a.path : undefined));
  return (
    <button className={`w-16 h-16 rounded-md overflow-hidden shrink-0 border-2 ${on ? 'border-accent' : 'border-transparent'} bg-ink-950`} onClick={onClick} title={a?.title} data-testid="story-media">
      {url ? <img src={url} className="w-full h-full object-cover" /> : <span className="text-[10px] text-slate-400 p-1 block">{a?.title ?? '?'}</span>}
    </button>
  );
}

/** Letzter Auftrag dieser Sitzung – damit „Andere Version“ auch nach dem Schließen noch geht */
const autoMemo: { brief: string; material: string; secs: number; draft: AutoDraft | null } = { brief: '', material: '', secs: 30, draft: null };

export default function StoryFactory({ onClose }: { onClose: () => void }) {
  const saved = useProject((s) => s.project?.data.story);
  const [plan, setPlan] = useState<StoryPlan | null>(saved ?? null);
  const [topic, setTopic] = useState<TopicId>(saved?.topic ?? 'wahr');
  const [title, setTitle] = useState(saved?.title ?? '');
  const [script, setScriptText] = useState(saved?.script ?? '');
  const [step, setStep] = useState<'skript' | 'plan' | 'produktion'>(saved ? 'plan' : 'skript');
  const [voices, setVoices] = useState<Voice[]>([]);
  const [run, setRun] = useState<StoryRun>({ voice: 'none', subtitles: true, music: true, sfx: true, sourcesCard: true, titleCard: true, subStyle: 'Karaoke-Untertitel' });
  const [busy, setBusy] = useState<{ p: number; label: string } | null>(null);
  const hasTakes = useProject((s) => !!s.project?.data.prompter?.sections.some((x) => x.takes.some((t) => t.kind === 'audio')));
  useEffect(() => { readyVoices().then(setVoices).catch(() => {}); }, []);
  useEffect(() => { if (plan) loadAssets(plan.scenes.flatMap((s) => s.media)); }, [plan]);
  const open = useMemo(() => (plan ? openSources(plan) : []), [plan]);
  const total = plan ? plan.scenes.reduce((t, s) => t + s.dur, 0) : 0;

  const makePlan = async () => {
    setBusy({ p: 0.3, label: 'Plan wird erstellt …' });
    try {
      const p = await matchStoryMedia(planStory(script, topic, title.trim()));
      setPlan(p); saveStory(p); setStep('plan'); haptic('tap');
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
    setBusy(null);
  };
  const upd = (i: number, patch: Partial<Scene>) => setPlan((p) => p && { ...p, scenes: p.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const keep = () => { if (plan) saveStory(plan); };

  // Video aus einem Satz: Sprach-KI schreibt Szenen + Bild-Suchwörter → Plan → (optional) gleich produzieren
  const ai = useLlmRun();
  const [brief, setBrief] = useState(autoMemo.brief);
  const [material, setMaterial] = useState(autoMemo.material);
  const [secs, setSecs] = useState(autoMemo.secs);
  const [autoProduce, setAutoProduce] = useState(true);
  const [last, setLastState] = useState<AutoDraft | null>(autoMemo.draft);
  const setLast = (d: AutoDraft) => { setLastState(d); Object.assign(autoMemo, { draft: d, brief, material, secs }); };
  const autoVideo = async (again = false) => {
    const avoid = again && last ? last : undefined;
    const r = await ai.run(autoVideoPrompt({ brief, seconds: secs, material, avoid }), 90 + sceneCount(secs) * 70, again);
    if (!r?.text.trim()) return;
    const d = parseAutoVideo(r.text, brief.trim().slice(0, 60));
    if (!d.scenes.length) { toast('Die KI hat keine Szenen geliefert – bitte Auftrag genauer beschreiben.', 'error'); return; }
    setLast(d);
    setTitle(d.title); setScriptText(d.scenes.map((x) => x.text).join('\n\n'));
    setBusy({ p: 0.2, label: 'Passendes Material suchen …' });
    try {
      const p = await matchStoryMedia(draftToPlan(d, { material }));
      setPlan(p); saveStory(p); haptic('tap');
      const missing = p.scenes.filter((x) => !x.media.length).length;
      if (!autoProduce) { setStep('plan'); toast(`Plan fertig: ${p.scenes.length} Szenen${missing ? ` · ${missing} ohne passendes Material (siehe „Material-Liste“)` : ''}`, 'ok'); setBusy(null); return; }
      const voice = voices[0]?.id ?? 'none';
      const res = await produceStory(p, { ...run, voice }, (pp, label) => setBusy({ p: pp, label }));
      toast(`Video fertig: ${res.scenes} Szenen, ${fmtTime(res.duration)}${voice === 'none' ? ' (ohne Stimme – Vorlesestimme im Download-Center laden)' : ''}${res.missingMedia ? ` · ${res.missingMedia} Szenen ohne Bild` : ''} – mit ↶ rückgängig`, 'ok');
      onClose();
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
    setBusy(null);
  };

  const produce = async () => {
    if (!plan) return;
    keep();
    setBusy({ p: 0, label: 'Start …' });
    try {
      const r = await produceStory(plan, run, (p, label) => setBusy({ p, label }));
      toast(`Fertig: ${r.scenes} Szenen, ${fmtTime(r.duration)}${r.missingMedia ? ` · ${r.missingMedia} Szenen ohne Bild` : ''} – mit ↶ rückgängig`, 'ok');
      onClose();
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
    setBusy(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink-950 flex flex-col" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }} data-testid="story">
      <div className="flex items-center gap-2 px-3 h-12 shrink-0 border-b border-ink-800 bg-ink-900">
        <b className="text-sm">📖 Story Factory</b>
        <div className="flex gap-1 ml-2">
          {(['skript', 'plan', 'produktion'] as const).map((s, i) => (
            <button key={s} className={`px-2.5 h-8 rounded-md text-xs ${step === s ? 'bg-accent text-ink-950 font-semibold' : 'bg-ink-800 text-slate-300'}`} disabled={s !== 'skript' && !plan} onClick={() => { keep(); setStep(s); }} data-testid={`story-step-${s}`}>{i + 1}. {s === 'skript' ? 'Skript' : s === 'plan' ? 'Plan' : 'Produktion'}</button>
          ))}
        </div>
        <span className="flex-1" />
        <button className="w-10 h-10 grid place-items-center rounded-lg bg-ink-700" onClick={() => { keep(); onClose(); }} aria-label="Schließen">✕</button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {step === 'skript' && (
          <div className="max-w-3xl mx-auto flex flex-col gap-3">
            <div className="rounded-xl border border-ink-700 bg-ink-900 p-3 flex flex-col gap-2" data-testid="auto-video">
              <b className="text-sm">🧠 Video aus einem Satz</b>
              <p className="text-xs text-slate-400">Sag, worum es gehen soll und welches Material passt. Die Sprach-KI schreibt Szenen und Sprechtext, die App sucht Material in deiner Mediathek und schneidet mit Stimme, Untertiteln und Musik. Alles läuft auf dem Gerät; danach ist jeder Schritt änderbar.</p>
              <textarea className="field min-h-[70px]" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="z. B. Ein ruhiges Video über einen Herbstmorgen im Wald, Ende mit Sonnenaufgang" data-testid="auto-brief" />
              <div className="flex flex-wrap gap-2 items-center">
                <input className="field !w-auto flex-1 min-w-[160px]" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="Material: z. B. Natur, Drohne, Nebel" data-testid="auto-material" />
                <select className="field !w-auto" value={secs} onChange={(e) => setSecs(Number(e.target.value))} data-testid="auto-secs" aria-label="Länge">{[15, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} s</option>)}</select>
                <label className="text-xs flex items-center gap-1.5"><input type="checkbox" checked={autoProduce} onChange={(e) => setAutoProduce(e.target.checked)} data-testid="auto-produce" /> gleich fertig schneiden</label>
              </div>
              <button className="opt-on !py-3" disabled={!brief.trim() || ai.running || !!busy} onClick={() => autoVideo(false)} data-testid="auto-go">{ai.running ? 'KI schreibt …' : '✨ Video erstellen'}</button>
              {last && !ai.running && <button className="opt" disabled={!brief.trim() || !!busy} onClick={() => autoVideo(true)} data-testid="auto-again" title="Gleicher Auftrag, neue Fassung – ersetzt die vorige im Projekt (↶ holt sie zurück)">🎲 Andere Version (zuletzt: „{last.title}“)</button>}
              <AiLive ai={ai} testid="auto-live" />
            </div>
            <p className="text-sm text-slate-300">Oder schreib bzw. füge dein Skript ein (Absätze = Szenen). Die KI erstellt daraus einen Produktionsplan: Szenen mit Zeiten, Bild-Ideen, Suchbegriffen, Musik, Sounds, Übergängen – und markiert jede Behauptung, die du mit einer Quelle belegen solltest. <b>Die App erfindet keine Fakten.</b></p>
            <div className="flex flex-wrap gap-1.5">{STORY_TOPICS.map((t) => <button key={t.id} className={topic === t.id ? 'opt-on' : 'opt'} onClick={() => setTopic(t.id)} data-testid={`story-topic-${t.id}`}>{t.label}</button>)}</div>
            <input className="field" placeholder="Titel (z. B. Die Frau, die drei Schiffsunglücke überlebte)" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="story-title" />
            <textarea className="field min-h-[300px] !text-base" value={script} onChange={(e) => setScriptText(e.target.value)} placeholder={'Im April 1912 stach die Titanic in See …\n\nIn der Nacht zum 15. April …'} data-testid="story-script" />
            <div className="text-xs text-slate-400">{script.split(/\s+/).filter(Boolean).length} Wörter · ca. {fmtTime(estimate(script))} Sprechzeit</div>
            <button className="opt-on !py-3" disabled={!script.trim() || !!busy} onClick={makePlan} data-testid="story-plan">🧠 Produktionsplan erstellen</button>
          </div>
        )}
        {step === 'plan' && plan && (
          <div className="max-w-4xl mx-auto flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-300">{plan.scenes.length} Szenen · ca. {fmtTime(total)} · Musik: <b>{mainMood(plan)}</b></span>
              <span className="flex-1" />
              <button className="opt !min-h-[36px] !text-xs" onClick={async () => { const p = await matchStoryMedia(plan); setPlan(p); saveStory(p); toast('Medien neu zugeordnet', 'ok'); }} data-testid="story-rematch">🔁 Medien neu zuordnen</button>
              <button className="opt !min-h-[36px] !text-xs" onClick={async () => { try { await navigator.clipboard.writeText(shoppingList(plan)); toast('Material-Liste kopiert', 'ok'); } catch { toast(shoppingList(plan)); } }} data-testid="story-list">📋 Material-Liste</button>
              <button className="opt !min-h-[36px] !text-xs" onClick={() => { keep(); storyToPrompter(plan); onClose(); useUI.getState().setModal('prompter'); }} data-testid="story-prompter">📜 Im Teleprompter aufnehmen</button>
            </div>
            <div className={`rounded-xl p-3 text-sm ${open.length ? 'bg-warn/15 text-warn' : 'bg-ok/15 text-ok'}`} data-testid="story-facts">
              {open.length ? <>⚠️ <b>{open.length} Szene{open.length > 1 ? 'n' : ''} mit Behauptungen ohne Quelle.</b> Trag bei jeder Szene eine nachprüfbare Quelle ein (Link, Buch, Archiv). Die App kann Fakten offline nicht selbst prüfen.</> : <>✓ Alle markierten Behauptungen haben eine Quelle.</>}
            </div>
            {plan.scenes.map((s, i) => (
              <div key={s.id} className="panel p-3 flex flex-col gap-2" data-testid={`story-scene-${i}`}>
                <div className="flex items-start gap-2">
                  <span className="text-accent font-bold text-sm">{i + 1}</span>
                  <textarea className="field flex-1 !text-sm min-h-[60px]" value={s.text} onChange={(e) => upd(i, { text: e.target.value, dur: estimate(e.target.value) })} />
                  <span className="text-xs text-slate-400 w-12 text-right">{s.dur.toFixed(1)} s</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-300">
                  <span>🎥 <b>Bild:</b> {s.shot}</span>
                  <span>🎵 <b>Stimmung:</b> {s.mood} · <b>Übergang:</b> {s.transition === 'none' ? '–' : s.transition} · <b>Bewegung:</b> {s.motion}</span>
                  <span>🔎 <b>Suchbegriffe:</b> {s.search.join(', ') || '–'}</span>
                  <span>🔊 <b>Sounds:</b> {s.sfx.join(', ') || '–'}</span>
                </div>
                {s.claims.length > 0 && (
                  <div className="text-xs flex flex-col gap-1">
                    <span className="text-warn">Belegen: {s.claims.map((c) => `„${c.length > 70 ? c.slice(0, 70) + '…' : c}“`).join(' · ')}</span>
                    <input className="field !text-xs" placeholder="Quelle (Link, Buch, Archiv …)" value={s.source ?? ''} onChange={(e) => upd(i, { source: e.target.value })} onBlur={keep} data-testid={`story-source-${i}`} />
                  </div>
                )}
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {s.media.length ? s.media.map((id, k) => <Thumb key={id} id={id} on={(s.chosen ?? 0) === k} onClick={() => upd(i, { chosen: k })} />) : <span className="text-xs text-slate-500">Kein passendes Material im Data Center – siehe Suchbegriffe / Material-Liste.</span>}
                  <span className="flex-1" />
                  <label className="text-xs flex items-center gap-1 shrink-0"><input type="checkbox" checked={!!s.illustration} onChange={(e) => upd(i, { illustration: e.target.checked })} /> Illustration (kennzeichnen)</label>
                </div>
              </div>
            ))}
            <button className="opt-on !py-3" onClick={() => { keep(); setStep('produktion'); }} data-testid="story-next">Weiter zur Produktion →</button>
          </div>
        )}
        {step === 'produktion' && plan && (
          <div className="max-w-2xl mx-auto flex flex-col gap-3">
            <span className="text-xs text-slate-400">Sprecher</span>
            <div className="flex flex-wrap gap-1.5">
              <button className={run.voice === 'none' ? 'opt-on' : 'opt'} onClick={() => setRun({ ...run, voice: 'none' })} data-testid="story-voice-none">Ohne Stimme (Zeiten geschätzt)</button>
              <button className={run.voice === 'prompter' ? 'opt-on' : 'opt'} disabled={!hasTakes} onClick={() => setRun({ ...run, voice: 'prompter' })} data-testid="story-voice-prompter">🎤 Meine Teleprompter-Aufnahmen</button>
              {voices.map((v) => <button key={v.id} className={run.voice === v.id ? 'opt-on' : 'opt'} onClick={() => setRun({ ...run, voice: v.id })}>🗣 {v.label}</button>)}
            </div>
            {!voices.length && <p className="text-[11px] text-slate-500">Eine Vorlesestimme gibt es im Download-Center (einmal laden, dann offline).</p>}
            <div className="grid grid-cols-2 gap-x-3">
              {([['subtitles', 'Untertitel'], ['music', 'Hintergrundmusik (leiser unter Sprache)'], ['sfx', 'Soundeffekte je Szene'], ['titleCard', 'Titelkarte am Anfang'], ['sourcesCard', 'Quellen-Einblendung am Ende']] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm min-h-[40px]"><input type="checkbox" className="w-5 h-5" checked={run[k]} onChange={(e) => setRun({ ...run, [k]: e.target.checked })} data-testid={`story-opt-${k}`} /> {l}</label>
              ))}
            </div>
            {open.length > 0 && <div className="rounded-xl bg-warn/15 text-warn p-3 text-sm">⚠️ Noch {open.length} Szene(n) ohne Quelle. Du kannst trotzdem produzieren – prüf die Fakten aber vor dem Veröffentlichen.</div>}
            {busy ? (
              <div className="flex flex-col gap-1.5"><div className="text-xs text-slate-300">{busy.label}</div><div className="h-2 rounded bg-ink-900 overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${Math.round(busy.p * 100)}%` }} /></div></div>
            ) : (
              <button className="opt-on !py-3" onClick={produce} data-testid="story-produce">🎬 Video produzieren</button>
            )}
            <p className="text-[11px] text-slate-500">Alles wird als normale Clips in die Timeline gelegt und bleibt bearbeitbar. Originale bleiben unverändert, ↶ macht alles rückgängig.</p>
          </div>
        )}
      </div>
    </div>
  );
}
