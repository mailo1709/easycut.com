// Effekte, Transform/Keyframes, Chroma Key, Masken, Tempokurven – als Werkzeug-Panels registriert
import type { Clip, Keyframe, MaskShape, Transform } from '../../types';
import BezierEditor from './BezierEditor';
import SpeedPointsEditor from './SpeedPointsEditor';
import { toast } from '../../store/uiStore';
import ColorField from '../color/ColorPicker';
import { updateClip } from '../../store/actions';
import { useProject } from '../../store/projectStore';
import { EFFECTS } from '../../engine/effects';
import { transformAt, upsertKeyframe, SPEED_CURVES, IDENTITY, KEY_EASES, DEFAULT_BEZ, DEFAULT_SPEED_PTS } from '../../engine/motion';
import { pasteKeyframes } from '../../engine/keyframeClip';
import { registerPanel } from '../panels/registry';
import { registerClipTools } from '../editor/clipTools';
import { Row, Slider, Seg, pct } from './controls';

const set = (c: Clip, p: Partial<Clip>, live = false) => updateClip(c.id, p, live);
/** Zwischenablage für Keyframes (Zeiten relativ zum ersten Keyframe) – gilt in dieser Sitzung */
let kfBoard: Keyframe[] | null = null;

function EffectSection({ c }: { c: Clip }) {
  return (
    <Row label="Video-Effekt">
      <div className="grid grid-cols-4 gap-1.5">
        {EFFECTS.map((e) => (
          <button key={e.id} data-testid={`fx-${e.id}`} onClick={() => set(c, { effect: e.id === 'none' ? undefined : e.id })}
            className={`rounded-xl min-h-[60px] text-[10px] flex flex-col items-center justify-center gap-0.5 ${(c.effect ?? 'none') === e.id ? 'bg-accent text-ink-950 font-bold' : 'bg-ink-700'}`}>
            <span className="text-lg">{e.icon}</span>{e.label}
          </button>
        ))}
      </div>
      {c.effect && <Slider value={c.effectIntensity ?? 0.7} min={0} max={1} step={0.01} onChange={(v, l) => set(c, { effectIntensity: v }, l)} fmt={(v) => 'Stärke ' + pct(v)} />}
      {c.effect && <Slider value={c.effectSpeed ?? 1} min={0.1} max={4} step={0.05} onChange={(v, l) => set(c, { effectSpeed: v }, l)} fmt={(v) => 'Tempo ' + v.toFixed(2) + '×'} testid="fx-speed" />}
    </Row>
  );
}

/** Position/Größe/Drehung/Deckkraft – mit Keyframes, sobald welche gesetzt sind */
function TransformSection({ c }: { c: Clip }) {
  const time = useProject((s) => s.time);
  const local = Math.max(0, Math.min(c.duration, time - c.start));
  const cur = transformAt(c, local);
  const hasKf = !!c.keyframes?.length;
  const onKf = hasKf && c.keyframes!.some((k) => Math.abs(k.t - local) < 1 / 30);
  const change = (patch: Partial<Transform>, live: boolean) => {
    const next = { ...cur, ...patch };
    // Mit Keyframes: Änderung erzeugt/aktualisiert einen Keyframe am Abspielkopf (wie in CapCut)
    if (hasKf) set(c, { keyframes: upsertKeyframe(c.keyframes, local, next) }, live);
    else set(c, { transform: next }, live);
  };
  return (
    <>
      <div className="flex flex-wrap gap-1.5 items-center">
        <button className={onKf ? 'opt-on' : 'opt'} data-testid="kf-add" onClick={() => set(c, { keyframes: upsertKeyframe(c.keyframes, local, cur) })}>◆ Keyframe {onKf ? 'gesetzt' : 'hier setzen'}</button>
        {onKf && <button className="opt" onClick={() => set(c, { keyframes: c.keyframes!.filter((k) => Math.abs(k.t - local) >= 1 / 30) })}>✕ Keyframe löschen</button>}
        {hasKf && <button className="opt" onClick={() => set(c, { keyframes: undefined, transform: cur })}>Alle löschen</button>}
        {hasKf && <button className="opt" data-testid="kf-copy" onClick={() => { const t0 = c.keyframes![0].t; kfBoard = c.keyframes!.map((k) => ({ ...k, t: k.t - t0 })); toast(`${kfBoard.length} Keyframes kopiert`, 'ok'); }}>📋 Kopieren</button>}
        {kfBoard && <button className="opt" data-testid="kf-paste" onClick={() => { const r = pasteKeyframes(c.keyframes, kfBoard!, local, c.duration); set(c, { keyframes: r.keyframes }); toast(r.cut ? `${r.added} Keyframes eingefügt (${r.cut} passten nicht mehr in den Clip)` : `${r.added} Keyframes ab Abspielkopf eingefügt`, 'ok'); }}>📥 Einfügen</button>}
        <span className="text-[11px] text-slate-500">{hasKf ? `${c.keyframes!.length} Keyframes · Abspielkopf bewegen und Werte ändern` : 'Ohne Keyframes gilt die Einstellung für den ganzen Clip.'}</span>
      </div>
      {onKf && (() => {
        const k = c.keyframes!.find((x) => Math.abs(x.t - local) < 1 / 30)!;
        return (
          <Row label="Bewegung bis zu diesem Keyframe">
            <Seg value={k.ease ?? 'ease'} options={KEY_EASES} testid="kf-ease"
              onChange={(e) => set(c, { keyframes: c.keyframes!.map((x) => (x === k ? { ...x, ease: e, ...(e === 'custom' && !x.bez ? { bez: [...DEFAULT_BEZ] as Keyframe['bez'] } : {}) } : x)) })} />
            {k.ease === 'custom' && (
              <BezierEditor value={k.bez ?? DEFAULT_BEZ}
                onChange={(b, live) => set(c, { keyframes: c.keyframes!.map((x) => (Math.abs(x.t - k.t) < 1e-9 ? { ...x, bez: b } : x)) }, live)} />
            )}
          </Row>
        );
      })()}
      {hasKf && (
        <div className="relative h-8 rounded bg-ink-900" aria-label="Keyframes">
          {c.keyframes!.map((k) => (
            <button key={k.t} className="absolute top-1 w-6 h-6 -ml-3 text-warn" style={{ left: `${(k.t / c.duration) * 100}%` }}
              onClick={() => useProject.getState().setTime(c.start + k.t)} aria-label={`Keyframe ${k.t.toFixed(2)} s`}>◆</button>
          ))}
          <div className="absolute top-0 bottom-0 w-0.5 bg-white" style={{ left: `${(local / c.duration) * 100}%` }} />
        </div>
      )}
      {hasKf && (
        <Row label="Bewegungsunschärfe (aus der Keyframe-Bewegung)">
          <Slider value={c.motionBlur ?? 0} min={0} max={1} step={0.05} onChange={(v, l) => set(c, { motionBlur: v || undefined }, l)} fmt={(v) => (v ? pct(v) : 'Aus')} testid="kf-blur" />
        </Row>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Row label="Position X"><Slider value={+cur.x.toFixed(3)} min={-0.5} max={1.5} step={0.005} onChange={(v, l) => change({ x: v }, l)} fmt={pct} testid="tr-x" /></Row>
        <Row label="Position Y"><Slider value={+cur.y.toFixed(3)} min={-0.5} max={1.5} step={0.005} onChange={(v, l) => change({ y: v }, l)} fmt={pct} /></Row>
        <Row label="Größe"><Slider value={+cur.scale.toFixed(3)} min={0.1} max={3} step={0.01} onChange={(v, l) => change({ scale: v }, l)} fmt={pct} testid="tr-scale" /></Row>
        <Row label="Drehung"><Slider value={Math.round(cur.rotation)} min={-180} max={180} step={1} onChange={(v, l) => change({ rotation: v }, l)} fmt={(v) => v + '°'} /></Row>
      </div>
      <Row label="Deckkraft"><Slider value={+cur.opacity.toFixed(2)} min={0} max={1} step={0.01} onChange={(v, l) => change({ opacity: v }, l)} fmt={pct} /></Row>
      <div className="flex flex-wrap gap-1.5">
        <button className="opt" onClick={() => change({ x: 0.72, y: 0.22, scale: 0.4, rotation: 0 }, false)}>▣ Bild-in-Bild oben</button>
        <button className="opt" onClick={() => change({ x: 0.5, y: 0.75, scale: 0.5, rotation: 0 }, false)}>▣ unten</button>
        <button className="opt" onClick={() => change({ ...IDENTITY }, false)}>↺ Zurücksetzen</button>
      </div>
      <p className="text-[11px] text-slate-500">Tipp: Clip in der Vorschau mit dem Finger verschieben.</p>
    </>
  );
}

function ChromaSection({ c }: { c: Clip }) {
  const ck = c.chroma;
  return (
    <>
      <div className="flex gap-1.5 flex-wrap">
        <button className={!ck ? 'opt-on' : 'opt'} onClick={() => set(c, { chroma: undefined })}>Aus</button>
        <button className={ck?.color === '#00ff00' ? 'opt-on' : 'opt'} data-testid="chroma-green" onClick={() => set(c, { chroma: { color: '#00ff00', similarity: 0.35, smoothness: 0.1 } })}>🟩 Grün</button>
        <button className={ck?.color === '#0000ff' ? 'opt-on' : 'opt'} onClick={() => set(c, { chroma: { color: '#0000ff', similarity: 0.35, smoothness: 0.1 } })}>🟦 Blau</button>
        {ck && <div className="w-28"><ColorField label="Schlüsselfarbe (Green Screen)" alpha={false} value={ck.color} onChange={(v, l) => set(c, { chroma: { ...ck, color: v } }, l)} testid="color-chroma" /></div>}
      </div>
      {ck && (
        <>
          <Row label="Toleranz"><Slider value={ck.similarity} min={0.01} max={1} step={0.01} onChange={(v, l) => set(c, { chroma: { ...ck, similarity: v } }, l)} fmt={pct} /></Row>
          <Row label="Weiche Kante"><Slider value={ck.smoothness} min={0} max={0.5} step={0.01} onChange={(v, l) => set(c, { chroma: { ...ck, smoothness: v } }, l)} fmt={pct} /></Row>
        </>
      )}
      <p className="text-[11px] text-slate-500">Green-Screen-Clip auf die Overlay-Spur legen (Long-Press → ziehen), dann hier die Farbe entfernen.</p>
    </>
  );
}

const MASKS: { id: MaskShape; label: string }[] = [
  { id: 'none', label: 'Keine' }, { id: 'circle', label: '◯ Kreis' }, { id: 'rect', label: '▭ Rechteck' }, { id: 'rounded', label: '▢ Abgerundet' },
  { id: 'heart', label: '♥ Herz' }, { id: 'star', label: '★ Stern' }, { id: 'linear', label: '▤ Linear' },
];

function MaskSection({ c }: { c: Clip }) {
  const m = c.mask ?? { shape: 'none' as MaskShape, x: 0.5, y: 0.5, w: 0.7, h: 0.4, feather: 0.02, invert: false };
  const upd = (p: Partial<typeof m>, live = false) => set(c, { mask: { ...m, ...p } }, live);
  return (
    <>
      <Seg value={m.shape} options={MASKS} onChange={(v) => upd({ shape: v })} testid="mask" />
      {m.shape !== 'none' && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Row label="Mitte X"><Slider value={m.x} min={0} max={1} step={0.005} onChange={(v, l) => upd({ x: v }, l)} fmt={pct} /></Row>
            <Row label="Mitte Y"><Slider value={m.y} min={0} max={1} step={0.005} onChange={(v, l) => upd({ y: v }, l)} fmt={pct} /></Row>
            <Row label="Breite"><Slider value={m.w} min={0.05} max={2} step={0.01} onChange={(v, l) => upd({ w: v }, l)} fmt={pct} /></Row>
            <Row label="Höhe"><Slider value={m.h} min={0.05} max={2} step={0.01} onChange={(v, l) => upd({ h: v }, l)} fmt={pct} /></Row>
          </div>
          <Row label="Weiche Kante"><Slider value={m.feather} min={0} max={0.25} step={0.005} onChange={(v, l) => upd({ feather: v }, l)} fmt={pct} /></Row>
          <button className={m.invert ? 'opt-on' : 'opt'} onClick={() => upd({ invert: !m.invert })}>⇄ Umkehren</button>
        </>
      )}
    </>
  );
}

function SpeedCurveSection({ c }: { c: Clip }) {
  return (
    <>
      <Row label="Tempokurve">
        <div className="flex gap-1.5 overflow-x-auto scroll-thin pb-1">
          {SPEED_CURVES.map((s) => (
            <button key={s.id} className={(c.speedCurve ?? 'none') === s.id ? 'opt-on' : 'opt'} onClick={() => set(c, { speedCurve: s.id === 'none' ? undefined : s.id })} data-testid={`curve-${s.id}`}>
              <svg viewBox={`0 0 ${s.pts.length - 1} 3`} className="w-8 h-4" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" strokeWidth="0.3" points={s.pts.map((p, i) => `${i},${3 - p}`).join(' ')} /></svg>
              {s.label}
            </button>
          ))}
          <button className={c.speedCurve === 'custom' ? 'opt-on' : 'opt'} data-testid="curve-custom"
            onClick={() => set(c, { speedCurve: 'custom', speedPts: c.speedPts ?? [...DEFAULT_SPEED_PTS] })}>✏️ Eigene</button>
        </div>
      </Row>
      {c.speedCurve === 'custom' && <SpeedPointsEditor pts={c.speedPts ?? DEFAULT_SPEED_PTS} onChange={(p, l) => set(c, { speedPts: p }, l)} />}
      <Row label="Rückwärts">
        <div className="flex gap-1.5">
          <button className={!c.reverse ? 'opt-on' : 'opt'} onClick={() => set(c, { reverse: false })}>Vorwärts</button>
          <button className={c.reverse ? 'opt-on' : 'opt'} onClick={() => set(c, { reverse: true })} data-testid="reverse">⟲ Rückwärts</button>
        </div>
      </Row>
    </>
  );
}

// ── Registrierung ──
registerPanel('clip-effect', 'Effekte', (c) => <EffectSection c={c} />);
registerPanel('clip-adjust', 'Stärke der Effekt-Ebene', (c) => (
  <>
    <Row label="Stärke (wie stark die Ebene wirkt)"><Slider value={c.opacity ?? 1} min={0} max={1} step={0.01} onChange={(v, l) => set(c, { opacity: v }, l)} fmt={pct} testid="adjust-strength" /></Row>
    <p className="text-[11px] text-slate-500">Die Effekt-Ebene verändert alles, was zu dieser Zeit darunter liegt (Videos, Bilder, Sticker) – Texte bleiben unverändert. Ein-/Ausblenden unter „Länge“.</p>
  </>
));
registerPanel('clip-transform', 'Transformieren', (c) => <TransformSection c={c} />);
registerPanel('clip-chroma', 'Chroma Key', (c) => <ChromaSection c={c} />);
registerPanel('clip-mask', 'Maske', (c) => <MaskSection c={c} />);
registerPanel('clip-speed', 'Tempo', (c) => <SpeedCurveSection c={c} />);

registerClipTools((c, kind) => {
  if (c.track === 'adjust') return [{ id: 'clip-effect', icon: '✦', label: 'Effekte' }];
  const visual = c.track === 'video' || c.track === 'overlay';
  if (!visual || kind === 'audio') return [];
  return [
    { id: 'clip-effect', icon: '✦', label: 'Effekte' },
    { id: 'clip-transform', icon: '◆', label: 'Keyframes' },
    { id: 'clip-mask', icon: '◐', label: 'Maske' },
    ...(c.track === 'overlay' ? [{ id: 'clip-chroma', icon: '🟩', label: 'Chroma' }] : []),
  ];
});

export { EffectSection, TransformSection };
