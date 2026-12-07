import { useState } from 'react';
import LumaPicker from './LumaPicker';
import { AdjustSection } from './AiSections';
import { LutSection } from './LutSection';
import { VolumeKeysSection } from './AudioFxSections';
import type { Clip } from '../../types';
import { updateClip, setTransition, maxDurationFor } from '../../store/actions';
import { getAsset } from '../../engine/assets';
import { useProject } from '../../store/projectStore';
import { toast } from '../../store/uiStore';
import { FILTERS, KENBURNS } from '../../engine/effects';
import TransitionGrid from '../transitions/TransitionGrid';
import { Row, Slider, Seg, pct, sec } from './controls';
import { fmtTime } from '../format';

const set = (c: Clip, p: Partial<Clip>, live = false) => updateClip(c.id, p, live);

export function ClipHeader({ c }: { c: Clip }) {
  const a = getAsset(c.assetId);
  return (
    <div>
      <div className="text-sm font-bold truncate">{c.text ? 'Text' : a?.title ?? 'Clip'}</div>
      <div className="text-[11px] text-slate-500">Start {fmtTime(c.start, true)} · Länge {c.duration.toFixed(2)} s{a?.license ? ` · ${a.license}` : ''}</div>
    </div>
  );
}

export function DurationSection({ c }: { c: Clip }) {
  return (
    <Row label="Länge">
      <Slider value={+c.duration.toFixed(1)} min={0.2} max={Math.min(120, maxDurationFor(c))} step={0.1} onChange={(v, l) => set(c, { duration: v }, l)} fmt={sec} />
    </Row>
  );
}

export function SpeedSection({ c }: { c: Clip }) {
  const a = getAsset(c.assetId);
  return (
    <Row label="Geschwindigkeit">
      <div className="flex flex-wrap gap-1.5">
        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
          <button key={s} className={c.speed === s ? 'opt-on' : 'opt'} data-testid={`speed-${s}`} onClick={() => {
            // Länge anpassen, damit derselbe Quellausschnitt erhalten bleibt
            const srcLen = c.duration * c.speed;
            set(c, { speed: s, duration: a?.kind === 'image' ? c.duration : srcLen / s });
          }}>{s}×</button>
        ))}
      </div>
    </Row>
  );
}

export function VolumeSection({ c }: { c: Clip }) {
  return (
    <>
      <Row label="Lautstärke">
        <Slider value={c.volume} min={0} max={2} step={0.01} onChange={(v, l) => set(c, { volume: v }, l)} fmt={pct} testid="volume" />
      </Row>
      <FadeSection c={c} />
      <VolumeKeysSection c={c} />
    </>
  );
}

export function FadeSection({ c }: { c: Clip }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Row label="Einblenden"><Slider value={c.fadeIn} min={0} max={Math.min(5, c.duration / 2)} step={0.05} onChange={(v, l) => set(c, { fadeIn: v }, l)} fmt={sec} /></Row>
      <Row label="Ausblenden"><Slider value={c.fadeOut} min={0} max={Math.min(5, c.duration / 2)} step={0.05} onChange={(v, l) => set(c, { fadeOut: v }, l)} fmt={sec} /></Row>
    </div>
  );
}

export function TransitionSection({ c }: { c: Clip }) {
  // Selektor liefert einen primitiven Wert (neue Arrays würden Endlos-Renders auslösen)
  const firstVideoId = useProject((s) => s.project?.data.clips.find((x) => x.track === 'video')?.id);
  if (c.track !== 'video') return null;
  if (firstVideoId === c.id) return <p className="text-sm text-slate-400">Der erste Clip hat keinen Übergang davor. Wähle den 2. oder einen späteren Clip.</p>;
  return (
    <Row label="Übergang davor">
      <TransitionGrid value={c.transitionIn?.type === 'luma' ? undefined : c.transitionIn?.type}
        onPick={(t) => setTransition(c.id, t ? { type: t, duration: c.transitionIn?.duration ?? 0.6 } : undefined)} />
      <LumaPicker c={c} />
      {c.transitionIn && <Slider value={c.transitionIn.duration} min={0.2} max={2} step={0.05} onChange={(v, l) => set(c, { transitionIn: { ...c.transitionIn!, duration: v } }, l)} fmt={(v) => 'Dauer ' + v.toFixed(2) + 's'} />}
      {c.transitionIn && (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {([['linear', 'Gleichmäßig'], ['smooth', 'Weich'], ['fast', 'Schnell → langsam'], ['slow', 'Langsam → schnell'], ['bounce', 'Federnd']] as const).map(([id, l]) => (
            <button key={id} className={(c.transitionIn!.ease ?? 'linear') === id ? 'opt-on' : 'opt'} onClick={() => set(c, { transitionIn: { ...c.transitionIn!, ease: id } })} data-testid={`ease-${id}`}>{l}</button>
          ))}
        </div>
      )}
    </Row>
  );
}

export function FilterSection({ c }: { c: Clip }) {
  return (
    <>
    <Row label="Farbfilter">
      <div className="grid grid-cols-4 gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => set(c, { filter: f.id })} data-testid={`filter-${f.id}`}
            className={`rounded-xl p-1 min-h-[60px] text-[10px] flex flex-col items-center justify-center gap-1 ${(c.filter ?? 'none') === f.id ? 'bg-accent text-ink-950 font-bold' : 'bg-ink-700'}`}>
            <span className="w-7 h-7 rounded-full border-2 border-white/20" style={{ background: f.swatch }} />{f.label}
          </button>
        ))}
      </div>
      {c.filter && c.filter !== 'none' && <Slider value={c.filterIntensity ?? 1} min={0} max={1} step={0.01} onChange={(v, l) => set(c, { filterIntensity: v }, l)} fmt={pct} />}
    </Row>
    <AdjustSection c={c} />
    <LutSection c={c} />
    </>
  );
}

export function MotionSection({ c }: { c: Clip }) {
  return (
    <>
      <Row label="Ken Burns (Zoom/Schwenk)"><Seg value={c.kenBurns ?? 'none'} options={KENBURNS} onChange={(v) => set(c, { kenBurns: v })} /></Row>
      <Row label="Wackeln (Shake)"><Slider value={c.shake ?? 0} min={0} max={1} step={0.01} onChange={(v, l) => set(c, { shake: v }, l)} fmt={pct} /></Row>
      <Row label="Bildausschnitt"><Seg value={c.fit ?? 'cover'} options={[{ id: 'cover', label: 'Füllen' }, { id: 'contain', label: 'Einpassen' }]} onChange={(v) => set(c, { fit: v })} /></Row>
      <SceneFormat c={c} />
    </>
  );
}

export function OverlaySection({ c }: { c: Clip }) {
  return (
    <>
      <Row label="Deckkraft"><Slider value={c.opacity ?? 1} min={0} max={1} step={0.01} onChange={(v, l) => set(c, { opacity: v }, l)} fmt={pct} /></Row>
      <Row label="Mischmodus">
        <Seg value={c.blend ?? 'screen'} options={[{ id: 'normal', label: 'Normal' }, { id: 'screen', label: 'Aufhellen' }, { id: 'add', label: 'Addieren' }, { id: 'multiply', label: 'Multiplizieren' }]} onChange={(v) => set(c, { blend: v })} />
      </Row>
    </>
  );
}

const SCENE_AR = [{ id: '0', label: 'Projekt' }, { id: '1.7778', label: '16:9' }, { id: '0.5625', label: '9:16' }, { id: '1', label: '1:1' }, { id: '0.8', label: '4:5' }, { id: '2.39', label: 'Kino' }];
/** Eigenes Seitenverhältnis nur für diese Szene – Original bleibt unverändert, jederzeit umstellbar */
function SceneFormat({ c }: { c: Clip }) {
  const fr = c.frame;
  const cur = fr ? (SCENE_AR.find((o) => Math.abs(Number(o.id) - fr.aspect) < 0.01)?.id ?? 'x') : '0';
  return (
    <Row label="Szenen-Format (nur dieser Clip)">
      <div className="flex flex-wrap gap-1" data-testid="scene-ar">
        {SCENE_AR.map((o) => (
          <button key={o.id} className={`px-2 py-1.5 rounded-lg text-xs ${cur === o.id ? 'bg-accent text-ink-950 font-bold' : 'bg-ink-700'}`} data-testid={`scene-ar-${o.label}`}
            onClick={() => set(c, { frame: o.id === '0' ? undefined : { aspect: Number(o.id), bg: fr?.bg ?? 'blur', color: fr?.color } })}>{o.label}</button>
        ))}
      </div>
      <ReframeButton c={c} />
      {fr && (
        <div className="flex items-center gap-1 mt-1.5">
          <Seg value={fr.bg} options={[{ id: 'blur', label: 'Unschärfe' }, { id: 'color', label: 'Farbe' }, { id: 'none', label: 'Projekt-Hintergrund' }]} onChange={(v) => set(c, { frame: { ...fr, bg: v } })} />
          {fr.bg === 'color' && <input type="color" value={fr.color ?? '#000000'} onChange={(e) => set(c, { frame: { ...fr, color: e.target.value } })} className="w-9 h-9 rounded bg-transparent" data-testid="scene-ar-color" aria-label="Hintergrundfarbe" />}
        </div>
      )}
    </Row>
  );
}

/** Smart Reframing im Projekt: Person finden (lokale Freistell-KI) und den Ausschnitt per Keyframes mitführen */
function ReframeButton({ c }: { c: Clip }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const { canReframe, reframeKeys } = await import('../../export/formatFactoryCore');
    if (!canReframe(c)) { toast('Geht nur bei Bild/Video mit „Füllen“ und ohne eigene Bewegung (Keyframes/Transformieren).'); return; }
    const a = getAsset(c.assetId);
    const d = useProject.getState().project?.data;
    if (!a?.width || !a.height || !d) { toast('Bildgröße des Mediums unbekannt.'); return; }
    setBusy(true);
    try {
      const { personCenters } = await import('../../export/formatFactory');
      const cs = await personCenters(c);
      const keys = reframeKeys(cs, a.width / a.height, c.frame?.aspect ?? d.width / d.height, c.duration);
      if (!cs.some((x) => x.u !== null)) toast('Keine Person im Bild gefunden – Ausschnitt bleibt mittig.');
      else if (!keys.length) toast('Person ist schon gut im Bild.');
      else { set(c, { keyframes: keys }); toast(`Ausschnitt folgt der Person (${keys.length} Punkte) – rückgängig mit ⌘Z`); }
    } catch (e: any) { toast('Reframing fehlgeschlagen: ' + (e?.message ?? e)); }
    setBusy(false);
  };
  return <button className="mt-1.5 w-full px-2 py-2 rounded-lg text-xs bg-ink-700 disabled:opacity-50" disabled={busy} onClick={run} data-testid="smart-reframe">{busy ? 'Suche Person …' : 'Person im Bild halten (Smart Reframing)'}</button>;
}
