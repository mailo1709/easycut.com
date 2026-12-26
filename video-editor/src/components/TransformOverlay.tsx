// Griffe für Bild/Video direkt in der Vorschau: Ecken = Größe, oberer Knopf = Drehen,
// Schere = Zuschneiden an den Kanten. Darunter eine Keyframe-Leiste (setzen, springen, löschen).
// Ziehen in der Bildmitte verschiebt weiterhin (Vorschau selbst). Mit Keyframes wird am Abspielkopf ein Punkt gesetzt.
import { useRef, useState } from 'react';
import type { Clip, Transform } from '../types';
import { useProject } from '../store/projectStore';
import { updateClip } from '../store/actions';
import { transformAt, upsertKeyframe } from '../engine/motion';
import { getAsset } from '../engine/assets';
import { seek } from '../engine/player';
import { toast } from '../store/uiStore';

type Crop = { l: number; t: number; r: number; b: number };
const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };
type Drag =
  | { kind: 'scale'; d0: number; s0: Transform }
  | { kind: 'rotate'; a0: number; s0: Transform }
  | { kind: 'crop'; edge: 'l' | 't' | 'r' | 'b'; px: number; py: number; c0: Crop };

/** Sichtbarer Rahmen des Clips (Anteil der Bildfläche), wie der Renderer ihn zeichnet */
function baseBox(c: Clip, W: number, H: number): [number, number] {
  if ((c.fit ?? 'cover') !== 'contain') return [1, 1];
  const a = getAsset(c.assetId);
  if (!a?.width || !a?.height) return [1, 1];
  const cr = c.crop ?? NO_CROP;
  const ra = (a.width * (1 - cr.l - cr.r)) / (a.height * (1 - cr.t - cr.b)), ro = W / H;
  return ra > ro ? [1, ro / ra] : [ra / ro, 1];
}

export default function TransformOverlay({ c, W, H }: { c: Clip; W: number; H: number }) {
  const time = useProject((s) => s.time);
  const [cropMode, setCropMode] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const local = Math.max(0, Math.min(c.duration, time - c.start));
  if (time < c.start - 0.001 || time > c.start + c.duration + 0.001) return null;
  const tr = transformAt(c, local);
  const [bw, bh] = baseBox(c, W, H);
  const cx = tr.x * W, cy = tr.y * H, w = bw * tr.scale * W, h = bh * tr.scale * H;
  const keys = [...(c.keyframes ?? [])].sort((a, b) => a.t - b.t);
  const onKey = keys.find((k) => Math.abs(k.t - local) < 1 / 30);
  const prev = [...keys].reverse().find((k) => k.t < local - 1 / 30);
  const next = keys.find((k) => k.t > local + 1 / 30);

  const write = (next: Transform) => {
    const cur = useProject.getState().project?.data.clips.find((x) => x.id === c.id);
    if (cur?.keyframes?.length) updateClip(c.id, { keyframes: upsertKeyframe(cur.keyframes, local, next) }, true);
    else updateClip(c.id, { transform: next }, true);
  };
  const pt = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const start = (d: Drag) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    useProject.getState().beginGesture();
    drag.current = d;
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const [px, py] = pt(e);
    if (d.kind === 'scale') {
      const s = Math.max(0.05, Math.min(8, (d.s0.scale * Math.hypot(px - cx, py - cy)) / d.d0));
      write({ ...d.s0, scale: Math.abs(s - 1) < 0.03 ? 1 : +s.toFixed(3) });
    } else if (d.kind === 'rotate') {
      let r = d.s0.rotation + ((Math.atan2(py - cy, px - cx) - d.a0) * 180) / Math.PI;
      r = ((r + 540) % 360) - 180;
      for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(r - snap) < 4) r = snap;
      write({ ...d.s0, rotation: +r.toFixed(1) });
    } else {
      // Kante ziehen: Verschiebung in Rahmen-Anteilen, ins gedrehte Koordinatensystem umgerechnet
      const a = (-tr.rotation * Math.PI) / 180;
      const dx0 = px - d.px, dy0 = py - d.py;
      const dx = (dx0 * Math.cos(a) - dy0 * Math.sin(a)) / Math.max(1, w), dy = (dx0 * Math.sin(a) + dy0 * Math.cos(a)) / Math.max(1, h);
      const c0 = d.c0, n = { ...c0 };
      const visW = 1 - c0.l - c0.r, visH = 1 - c0.t - c0.b;
      if (d.edge === 'l') n.l = c0.l + dx * visW;
      if (d.edge === 'r') n.r = c0.r - dx * visW;
      if (d.edge === 't') n.t = c0.t + dy * visH;
      if (d.edge === 'b') n.b = c0.b - dy * visH;
      for (const k of ['l', 't', 'r', 'b'] as const) n[k] = Math.max(0, Math.min(0.9, +n[k].toFixed(4)));
      if (n.l + n.r > 0.9 || n.t + n.b > 0.9) return;
      updateClip(c.id, { crop: n.l + n.t + n.r + n.b > 0 ? n : undefined }, true);
    }
  };
  const end = (e: React.PointerEvent) => { if (drag.current) e.stopPropagation(); drag.current = null; };

  const setKey = () => {
    useProject.getState().beginGesture();
    // Neue Punkte gleiten weich („smooth“) statt ruckartig
    updateClip(c.id, { keyframes: upsertKeyframe(c.keyframes, local, tr).map((k) => (Math.abs(k.t - local) < 1 / 30 && !onKey ? { ...k, ease: 'smooth' as const } : k)) });
    toast(onKey ? 'Keyframe aktualisiert' : 'Keyframe gesetzt – jetzt an eine andere Stelle springen und das Bild verändern', 'ok');
  };
  const delKey = () => {
    if (!onKey) return;
    useProject.getState().beginGesture();
    const rest = keys.filter((k) => k !== onKey);
    updateClip(c.id, rest.length ? { keyframes: rest } : { keyframes: undefined, transform: tr });
  };
  const jump = (t: number) => seek(c.start + t);

  const H_ = 'absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,.45)] ring-2 ring-black/10 touch-none transition-transform active:scale-125';
  const E_ = 'absolute bg-white/95 rounded-full shadow-[0_1px_6px_rgba(0,0,0,.45)] touch-none';
  // Griff-Positionen im (gedrehten) Rahmen, aber immer im sichtbaren Bild – sonst wären sie bei
  // bildfüllenden Clips in den Ecken der Vorschau nicht greifbar
  const ang = (tr.rotation * Math.PI) / 180;
  const at = (lx: number, ly: number) => {
    const x = cx + lx * Math.cos(ang) - ly * Math.sin(ang), y = cy + lx * Math.sin(ang) + ly * Math.cos(ang);
    return { left: Math.max(14, Math.min(W - 14, x)), top: Math.max(14, Math.min(H - 54, y)) }; // unten Platz für die Leiste
  };
  const wide = W >= 360; // schmale Hochformat-Vorschau: nur Symbole
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
  const edges = [['l', -1, 0], ['r', 1, 0], ['t', 0, -1], ['b', 0, 1]] as const;
  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none" data-testid="transform-overlay" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div className="absolute" style={{ left: cx, top: cy, width: w, height: h, transform: `translate(-50%, -50%) rotate(${tr.rotation}deg)` }}>
        <div className={`absolute inset-0 rounded-[3px] ${cropMode ? 'border-2 border-dashed border-white/90' : 'border-[1.5px] border-white/80'} shadow-[0_0_0_1px_rgba(0,0,0,.25)] transition-colors duration-200`} />
      </div>
      {!cropMode && corners.map(([sx, sy], i) => (
        <div key={i} className={`${H_} pointer-events-auto cursor-nwse-resize`} style={at((sx * w) / 2, (sy * h) / 2)} data-testid={`tf-scale-${i}`}
          onPointerDown={(e) => { const [px, py] = pt(e); start({ kind: 'scale', d0: Math.max(8, Math.hypot(px - cx, py - cy)), s0: tr })(e); }} onPointerMove={move} onPointerUp={end} />
      ))}
      {!cropMode && (
        <div className={`${H_} !w-6 !h-6 !-ml-3 !-mt-3 pointer-events-auto cursor-grab grid place-items-center text-[12px] text-black`} style={at(0, -h / 2 - 26)} data-testid="tf-rotate" title="Drehen (rastet bei 0°/90° ein)"
          onPointerDown={(e) => { const [px, py] = pt(e); start({ kind: 'rotate', a0: Math.atan2(py - cy, px - cx), s0: tr })(e); }} onPointerMove={move} onPointerUp={end}>↻</div>
      )}
      {cropMode && edges.map(([edge, sx, sy]) => (
        <div key={edge} className={`${E_} ${sx ? 'w-2 h-9 -ml-1 -mt-[18px] cursor-ew-resize' : 'h-2 w-9 -mt-1 -ml-[18px] cursor-ns-resize'} pointer-events-auto`} style={at((sx * w) / 2, (sy * h) / 2)} data-testid={`tf-crop-${edge}`}
          onPointerDown={(e) => { const [px, py] = pt(e); start({ kind: 'crop', edge, px, py, c0: { ...(c.crop ?? NO_CROP) } })(e); }} onPointerMove={move} onPointerUp={end} />
      ))}
      {/* Keyframe-Leiste unten in der Vorschau */}
      <div className="absolute left-1/2 -translate-x-1/2 bottom-2 pointer-events-auto flex items-center gap-0.5 whitespace-nowrap rounded-full bg-black/60 backdrop-blur-md px-1.5 py-1 text-[11px] text-white shadow-lg" data-testid="kf-bar">
        <button className="w-7 h-7 rounded-full hover:bg-white/15 disabled:opacity-30 transition" disabled={!prev} onClick={() => prev && jump(prev.t)} aria-label="Voriger Keyframe" data-testid="kf-prev">◀</button>
        <button className={`h-7 min-w-7 px-2 rounded-full transition ${onKey ? 'bg-amber-300 text-black' : 'hover:bg-white/15'}`} onClick={setKey} data-testid="kf-set" title="Aktuelle Position/Größe/Drehung als Keyframe merken" aria-label="Neuen Keyframe setzen">◆{wide && <span className="ml-1">{onKey ? 'Keyframe' : 'Keyframe setzen'}</span>}</button>
        <button className="w-7 h-7 rounded-full hover:bg-white/15 disabled:opacity-30 transition" disabled={!next} onClick={() => next && jump(next.t)} aria-label="Nächster Keyframe" data-testid="kf-next">▶</button>
        {onKey && <button className="w-7 h-7 rounded-full hover:bg-white/15 transition" onClick={delKey} aria-label="Diesen Keyframe löschen" data-testid="kf-del">✕</button>}
        <span className="w-px h-4 bg-white/25 mx-0.5" />
        <button className={`h-7 min-w-7 px-2 rounded-full transition ${cropMode ? 'bg-white text-black' : 'hover:bg-white/15'}`} onClick={() => setCropMode(!cropMode)} data-testid="tf-crop" title="Zuschneiden: an den Kanten ziehen" aria-label="Zuschneiden">{cropMode ? '✓' : '✂︎'}{wide && <span className="ml-1">{cropMode ? 'Fertig' : 'Zuschneiden'}</span>}</button>
        {keys.length > 0 && wide && <span className="px-1.5 text-white/60 tabular-nums" data-testid="kf-count">{keys.length} ◆</span>}
      </div>
    </div>
  );
}
