// KI-Regie: Stil, Länge, Musik wählen → fertiger Schnitt (ein Rückgängig-Schritt)
import { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from '../../store/projectStore';
import { toast, useUI } from '../../store/uiStore';
import { haptic } from '../../ui/haptics';
import { MUSIC_MOODS } from '../../types';
import { STYLES, type Style } from '../../ai/director';
import { directorSources, runDirector, type DirectorRun, type MusicChoice } from '../../store/directorActions';
import { stagePlan } from '../../store/planActions';
import { parseBrief } from '../../ai/brief';
import { myStyle } from '../../store/memoryActions';
import { top } from '../../ai/memory';

const LENGTHS: [number, string][] = [[0, 'Automatisch'], [15, '15 s'], [30, '30 s'], [45, '45 s'], [60, '60 s']];

export default function DirectorTab({ onDone }: { onDone?: () => void }) {
  const data = useProject((s) => s.project?.data);
  const sources = useMemo(() => (data ? directorSources(data) : []), [data]);
  // Letzte Einstellungen dieses Projekts übernehmen
  const last = useMemo(() => (useProject.getState().project?.data.aiDirector ?? {}) as Partial<DirectorRun>, []);
  const [style, setStyle] = useState<Style>(last.style ?? 'ausgewogen');
  const [target, setTarget] = useState(last.target ?? 0);
  const [music, setMusic] = useState<MusicChoice>(last.music && !String(last.music).startsWith('id:') ? last.music : 'auto');
  const [beatSync, setBeatSync] = useState(last.beatSync ?? true);
  const [transitions, setTransitions] = useState(last.transitions ?? true);
  const [zooms, setZooms] = useState(last.zooms ?? true);
  const [sfx, setSfx] = useState(last.sfx ?? true);
  const [keepSpeech, setKeepSpeech] = useState(last.keepSpeech ?? true);
  const [hook, setHook] = useState(last.hook ?? false);
  const [twist, setTwist] = useState(last.twist ?? false);
  const [brief, setBrief] = useState('');
  const [understood, setUnderstood] = useState<string[] | null>(null);
  const [fromMemory, setFromMemory] = useState<string | null>(null);
  // Neues Projekt ohne eigene KI-Einstellungen → mit deinem gewohnten Stil starten (Creator Memory)
  useEffect(() => {
    if (last.style) return;
    myStyle().then(({ stats, enabled }) => {
      if (!enabled) return;
      const st = top(stats.styles, 1)[0]?.[0] as Style | undefined, mood = top(stats.moods, 1)[0]?.[0];
      if (st && STYLES.some((x) => x.id === st)) setStyle(st);
      if (mood && MUSIC_MOODS.includes(mood as any)) setMusic(mood);
      if (st || mood) setFromMemory([st && `Stil ${st}`, mood && `Musik ${mood}`].filter(Boolean).join(', '));
    }).catch(() => {});
  }, []);
  const [title, setTitle] = useState(last.title ?? '');
  const [busy, setBusy] = useState<{ p: number; label: string } | null>(null);
  const seed = useRef(last.seed ?? 1);
  const abort = useRef<AbortController | null>(null);

  const run = async (again = false, over: Partial<DirectorRun> = {}) => {
    if (again) seed.current = (seed.current * 7 + 13) % 100000;
    abort.current = new AbortController();
    setBusy({ p: 0, label: 'Start …' });
    try {
      const keepIds = last.assetIds && useProject.getState().project?.data.aiDirector ? last.assetIds : undefined;
      let r: Awaited<ReturnType<typeof runDirector>> | undefined;
      const plan = await stagePlan(over.target || target ? `KI-Schnitt ${over.target || target} s` : 'KI-Schnitt', async () => {
        r = await runDirector({ assetIds: keepIds, style, target, music, beatSync, transitions, zooms, sfx, keepSpeech, title, hook, twist, seed: seed.current, ...over }, (p, label) => setBusy({ p, label }), abort.current!.signal);
      });
      haptic('heavy');
      if (plan && r) toast(`Vorschau: ${r.clips} Szenen, ${r.duration.toFixed(0)} s${r.music ? ' · Musik: ' + r.music : ''} – unten übernehmen oder verwerfen`, 'ok');
      onDone?.();
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
    finally { setBusy(null); abort.current = null; }
  };
  const fromBrief = () => {
    const b = parseBrief(brief);
    setUnderstood(b.understood);
    if (!b.understood.length) { toast('Nicht verstanden – nenne z. B. Länge, Stil, Einstieg oder Ende', 'error'); return; }
    if (b.style) setStyle(b.style);
    if (b.target) setTarget(b.target);
    if (b.music) setMusic(b.music);
    if (b.zooms !== undefined) setZooms(b.zooms);
    if (b.transitions !== undefined) setTransitions(b.transitions);
    if (b.sfx !== undefined) setSfx(b.sfx);
    if (b.title) setTitle(b.title);
    if (b.hook) setHook(true);
    if (b.twist) setTwist(true);
    const over: Partial<DirectorRun> = { ...(b.style && { style: b.style }), ...(b.target && { target: b.target }), ...(b.music && { music: b.music }), ...(b.zooms !== undefined && { zooms: b.zooms }), ...(b.transitions !== undefined && { transitions: b.transitions }), ...(b.sfx !== undefined && { sfx: b.sfx }), ...(b.title && { title: b.title }), ...(b.hook && { hook: true }), ...(b.twist && { twist: true }) };
    run(false, over);
  };

  const Toggle = ({ on, set, label, id }: { on: boolean; set: (b: boolean) => void; label: string; id: string }) => (
    <label className="flex items-center gap-2 text-sm min-h-[40px]"><input type="checkbox" className="w-5 h-5" checked={on} onChange={(e) => set(e.target.checked)} data-testid={`dir-${id}`} /> {label}</label>
  );

  return (
    <div className="flex flex-col gap-4" data-testid="director">
      <button className="rounded-xl border border-ink-700 bg-ink-900 p-3 text-left" onClick={() => useUI.getState().setModal('story')} data-testid="dir-auto-video">
        <b className="text-sm">🧠 Video aus einem Satz</b>
        <span className="block text-xs text-slate-400 mt-0.5">Sag, worum es geht und welches Material passt – die Sprach-KI schreibt die Szenen, die App sucht das Material und schneidet mit Stimme, Untertiteln und Musik.</span>
      </button>
      <p className="text-sm text-slate-300">
        Die KI sieht sich deine {sources.length ? <b>{sources.length} Videos/Bilder</b> : 'Videos/Bilder'} der Hauptspur an, nimmt die schärfsten, gut belichteten Stellen,
        lässt Wackler, dunkle Stellen und Leerlauf weg und baut daraus einen Schnitt mit Musik, Zooms und Übergängen.
      </p>
      {!sources.length && <div className="rounded-xl bg-warn/15 text-warn p-3 text-sm" data-testid="dir-empty">Lege zuerst Videos oder Bilder in die Timeline (Mediathek → antippen).</div>}

      <div className="flex flex-col gap-1.5 panel p-2.5">
        <span className="text-xs text-slate-400">Wunsch in eigenen Worten (optional)</span>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); fromBrief(); }}>
          <input className="field flex-1" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="z. B. Dynamisches 45-Sekunden-TikTok mit spannendem Einstieg und überraschendem Ende" enterKeyHint="go" data-testid="dir-brief" />
          <button type="submit" className="opt-on shrink-0" disabled={!brief.trim() || !!busy || !sources.length} data-testid="dir-brief-run">✨ Los</button>
        </form>
        {understood && <div className="text-xs" data-testid="dir-understood">{understood.length ? <span className="text-ok">Verstanden: {understood.join(' · ')}</span> : <span className="text-warn">Nichts erkannt</span>}</div>}
      </div>

      {fromMemory && <div className="text-[11px] text-slate-400" data-testid="dir-memory">🧠 Aus deinem Stil vorgeschlagen: {fromMemory}</div>}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-slate-400">Stil</span>
        <div className="grid grid-cols-3 gap-1.5">
          {STYLES.map((s) => (
            <button key={s.id} className={style === s.id ? 'opt-on' : 'opt'} onClick={() => setStyle(s.id)} data-testid={`dir-style-${s.id}`}>
              <span className="flex flex-col"><b>{s.label}</b><span className="text-[10px] opacity-75">{s.desc}</span></span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-slate-400">Länge</span>
        <div className="flex flex-wrap gap-1.5">{LENGTHS.map(([v, l]) => <button key={v} className={target === v ? 'opt-on' : 'opt'} onClick={() => setTarget(v)} data-testid={`dir-len-${v}`}>{l}</button>)}</div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-slate-400">Musik (aus deinem Data Center)</span>
        <div className="flex flex-wrap gap-1.5">
          {[['auto', 'Passend zum Stil'], ...MUSIC_MOODS.map((m) => [m, m[0].toUpperCase() + m.slice(1)]), ['keep', 'Meine behalten'], ['none', 'Keine']].map(([id, l]) => (
            <button key={id} className={music === id ? 'opt-on' : 'opt'} onClick={() => setMusic(id)} data-testid={`dir-music-${id}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-3">
        <Toggle on={beatSync} set={setBeatSync} label="Schnitte im Takt" id="beat" />
        <Toggle on={transitions} set={setTransitions} label="Übergänge" id="trans" />
        <Toggle on={zooms} set={setZooms} label="Zooms & Kamerafahrten" id="zoom" />
        <Toggle on={sfx} set={setSfx} label="Soundeffekte (Whoosh)" id="sfx" />
        <Toggle on={keepSpeech} set={setKeepSpeech} label="Sprache nie zerschneiden" id="speech" />
        <Toggle on={hook} set={setHook} label="Spannender Einstieg (beste Szene zuerst)" id="hook" />
        <Toggle on={twist} set={setTwist} label="Überraschendes Ende" id="twist" />
      </div>
      <input className="field" placeholder="Titel am Anfang (optional)" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="dir-title" />

      {busy ? (
        <div className="flex flex-col gap-1.5" data-testid="dir-busy">
          <div className="text-xs text-slate-300">{busy.label}</div>
          <div className="h-2 rounded bg-ink-950 overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${Math.round(busy.p * 100)}%` }} /></div>
          <button className="opt" onClick={() => abort.current?.abort()}>Abbrechen</button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button className="opt-on !py-3 col-span-2" disabled={!sources.length} onClick={() => run(false)} data-testid="dir-run">🎬 Video automatisch schneiden</button>
          <button className="opt" disabled={!sources.length} onClick={() => run(true)} data-testid="dir-again">🎲 Andere Variante</button>
          <button className="opt" onClick={() => useProject.getState().undo()} data-testid="dir-undo">↶ Rückgängig</button>
        </div>
      )}
      <p className="text-[11px] text-slate-500">
        Läuft komplett auf dem Gerät, ohne Internet. Deine Originaldateien werden nie verändert – die KI legt nur neue Clips in die Timeline.
        Du siehst den Schnitt zuerst als Vorschau und entscheidest: übernehmen, als neue Version speichern oder verwerfen. Die Analyse wird gemerkt, der zweite Durchlauf geht schnell.
      </p>
    </div>
  );
}
