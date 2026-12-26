import { useEffect, useRef, useState } from 'react';
import WindowOverlay from './color/WindowOverlay';
import { Renderer } from '../engine/renderer';
import { attachRenderer, togglePlay, requestStill } from '../engine/player';
import { useProject } from '../store/projectStore';
import { useUI, toast } from '../store/uiStore';
import { SAFE_ZONES, type SafePlatform } from '../ai/doctor';
import { updateText } from '../store/actions';
import { previewDragHandler } from './previewDrag';
import TransformOverlay from './TransformOverlay';
import { useColor, scopeTap } from '../color/colorStore';

/** Vorschau-Auflösung: kurze Seite 720 px, lange Seite passend zum Projektformat */
export const PREVIEW_Q = [360, 540, 720, 1080];
export function previewDims(w: number, h: number, q = useUI.getState().previewQ) {
  const k = q / Math.min(w, h);
  return { W: Math.round((w * k) / 2) * 2, H: Math.round((h * k) / 2) * 2 };
}

/** Vorschau im Projektformat. Tippen = Play/Pause; ausgewählten Text/Clip direkt verschieben. */
export default function Preview() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 200, h: 356 });
  const [err, setErr] = useState<string | null>(null);
  const fullscreen = useUI((s) => s.fullscreen);
  const safeZones = useUI((s) => s.safeZones);
  const previewQ = useUI((s) => s.previewQ);
  const safePlatform = useUI((s) => s.safePlatform);
  const SZ = SAFE_ZONES[safePlatform];
  const sel = useProject((s) => s.project?.data.clips.find((c) => c.id === s.selectedId));
  const pw = useProject((s) => s.project?.data.width ?? 1080);
  const ph = useProject((s) => s.project?.data.height ?? 1920);
  const rendRef = useRef<Renderer | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    let r: Renderer | null = null;
    try {
      const { W, H } = previewDims(pw, ph);
      r = new Renderer(canvasRef.current, W, H);
      r.tap = scopeTap;
      r.split = useColor.getState().compare ? useColor.getState().split : -1;
      rendRef.current = r;
      attachRenderer(r);
    } catch (e: any) {
      setErr(e.message);
    }
    return () => { attachRenderer(null); r?.destroy(); rendRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Vorher/Nachher-Trennlinie an den Renderer geben
  const compare = useColor((s) => s.compare);
  const split = useColor((s) => s.split);
  const refUrl = useColor((s) => s.refUrl);
  const winEdit = useColor((s) => s.winEdit);
  const picking = useColor((s) => s.picking);
  useEffect(() => {
    if (rendRef.current) rendRef.current.split = compare ? split : -1;
    requestStill();
  }, [compare, split]);
  const splitDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    if (e.type === 'pointerdown') (e.target as HTMLElement).setPointerCapture(e.pointerId);
    useColor.getState().set({ split: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) });
  };

  // Format geändert → Renderer-Größe anpassen
  useEffect(() => {
    const { W, H } = previewDims(pw, ph, previewQ);
    rendRef.current?.resize(W, H);
    requestStill();
  }, [pw, ph, previewQ]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const W = el.clientWidth - 8, H = el.clientHeight - 8;
      const ar = pw / ph;
      const h = Math.max(60, Math.min(H, W / ar));
      setSize({ w: Math.floor(h * ar), h: Math.floor(h) });
      requestStill();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fullscreen, pw, ph]);

  // Ziehen: Text-Position bzw. (ab Etappe 4) Clip-Transformation
  const lastTap = useRef(0);
  const drag = useRef<{ x: number; y: number; moved: boolean; apply?: (dx: number, dy: number) => void } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    // Pipette der Farbseite: Farbe an dieser Stelle messen
    const pk = useColor.getState().picking;
    if (pk) {
      const r = rendRef.current, st = useProject.getState(), box = (e.target as HTMLElement).getBoundingClientRect();
      if (r && st.project) pk(r.pick(st.project.data, st.time, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height, useColor.getState().pickRaw));
      drag.current = null;
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    let apply: ((dx: number, dy: number) => void) | undefined;
    if (sel?.text) {
      const ox = sel.text.x, oy = sel.text.y, id = sel.id;
      const snapC = (v: number) => (Math.abs(v - 0.5) < 0.02 ? 0.5 : v);
      apply = (dx, dy) => updateText(id, { x: snapC(Math.max(0, Math.min(1, ox + dx))), y: snapC(Math.max(0, Math.min(1, oy + dy))) }, true);
    } else if (sel) apply = previewDragHandler(sel);
    drag.current = { x: e.clientX, y: e.clientY, moved: false, apply };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / size.w, dy = (e.clientY - d.y) / size.h;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    if (!d.moved && d.apply) useProject.getState().beginGesture();
    d.moved = true;
    d.apply?.(dx, dy);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) {
      // Doppeltipp auf den ausgewählten Text → großes Eingabefeld
      const now = Date.now();
      if (sel?.text && now - lastTap.current < 400) {
        lastTap.current = 0;
        if (useProject.getState().playing) togglePlay();
        useUI.getState().setTextEdit(sel.id);
        return;
      }
      lastTap.current = now;
      togglePlay();
    }
  };

  return (
    <div className={fullscreen ? 'fixed inset-0 z-[60] bg-black flex flex-col' : 'flex-1 min-h-0 flex flex-col'}>
      <div ref={wrapRef} className="flex-1 min-h-0 w-full grid place-items-center" data-testid="preview-wrap"
        onClick={(e) => { if (e.target === e.currentTarget) useProject.getState().select(null); /* Tippen neben das Bild hebt die Auswahl auf */ }}>
        <div className="relative rounded-md overflow-hidden bg-black ring-1 ring-ink-700" style={{ width: size.w, height: size.h }}>
          <canvas ref={canvasRef} className={`w-full h-full block touch-none ${picking ? 'cursor-crosshair' : ''}`} data-testid="preview-canvas"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)} />
          {safeZones && size.h > size.w && (
            <div className="absolute inset-0 pointer-events-none text-[10px] text-white/90" data-testid="safe-zones">
              <div className="absolute inset-x-0 top-0 bg-black/45 border-b border-dashed border-white/40 grid place-items-center" style={{ height: `${SZ.top * 100}%` }}>{SZ.topText}</div>
              <div className="absolute inset-x-0 bottom-0 bg-black/45 border-t border-dashed border-white/40 p-1.5 flex flex-col justify-end" style={{ height: `${(1 - SZ.bottom) * 100}%` }}>{SZ.bottomText.map((t, i) => (i ? <span key={t}>{t}</span> : <b key={t}>{t}</b>))}</div>
              <div className="absolute right-0 bg-black/45 border-l border-dashed border-white/40 flex flex-col items-center justify-end gap-2 pb-2 text-base" style={{ top: '38%', bottom: `${(1 - SZ.bottom) * 100}%`, width: `${(1 - SZ.right) * 100}%` }}>{SZ.rightText.map((t) => <span key={t}>{t}</span>)}</div>
              <div className="absolute border border-white/25 rounded-sm" style={{ left: `${SZ.left * 100}%`, right: `${(1 - SZ.right) * 100}%`, top: `${SZ.top * 100}%`, bottom: `${(1 - SZ.bottom) * 100}%` }} />
            </div>
          )}
          <button className="absolute top-1 left-1 z-10 text-[10px] px-1.5 py-0.5 rounded bg-black/55 text-white/80 hover:text-white tabular-nums" title="Vorschauqualität – kleiner = flüssiger bei 4K (Export bleibt in voller Qualität)"
            onClick={(e) => { e.stopPropagation(); const i = PREVIEW_Q.indexOf(previewQ); const q = PREVIEW_Q[(i + 1) % PREVIEW_Q.length]; useUI.getState().setPreviewQ(q); toast(`Vorschau ${q}p${q < 720 ? ' – flüssiger' : q > 720 ? ' – schärfer, braucht mehr Leistung' : ''}`); }} data-testid="preview-quality">{previewQ}p</button>
          {safeZones && <div className="absolute top-1 right-1 z-10 flex gap-1 text-[10px]">
            {/* Ein Umschalt-Knopf statt drei: passt auch in die kleine Handy-Vorschau */}
            <button className="px-1.5 py-0.5 rounded bg-black/70" data-testid="safe-platform" title="Plattform wechseln"
              onClick={(e) => { e.stopPropagation(); const ks = Object.keys(SAFE_ZONES) as SafePlatform[]; useUI.getState().setSafePlatform(ks[(ks.indexOf(safePlatform) + 1) % ks.length]); }}>{SZ.label.split(' ')[0]}</button>
            <button className="px-1.5 py-0.5 rounded bg-black/70" onClick={() => useUI.getState().setSafeZones(false)} data-testid="safe-zones-off" aria-label="Sicherheitsbereiche ausblenden">✕</button>
          </div>}
          {compare && (
            <>
              {refUrl && <img src={refUrl} alt="Referenz" className="absolute inset-0 w-full h-full object-contain bg-black pointer-events-none" style={{ clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }} data-testid="compare-ref" />}
              <div className="absolute top-0 bottom-0 w-0.5 bg-white/80 pointer-events-none" style={{ left: `${split * 100}%` }} />
              <div className="absolute top-1/2 -mt-5 -ml-5 w-10 h-10 rounded-full bg-white/90 text-ink-950 grid place-items-center text-sm font-bold touch-none cursor-ew-resize shadow" style={{ left: `${split * 100}%` }}
                onPointerDown={splitDrag} onPointerMove={(e) => { if ((e.target as HTMLElement).hasPointerCapture?.(e.pointerId)) splitDrag(e); }} data-testid="compare-handle">⇔</div>
              <span className="absolute top-2 left-2 text-[10px] px-1.5 py-0.5 rounded bg-black/60 pointer-events-none">{refUrl ? 'Referenz' : 'Vorher'}</span>
              <span className="absolute top-2 right-2 text-[10px] px-1.5 py-0.5 rounded bg-black/60 pointer-events-none">Nachher</span>
            </>
          )}
          {winEdit && sel?.grade?.window && <WindowOverlay c={sel} W={size.w} H={size.h} />}
          {!winEdit && !picking && !compare && sel && !sel.text && (sel.track === 'video' || sel.track === 'overlay') && <TransformOverlay c={sel} W={size.w} H={size.h} />}
          {picking && <div className="absolute bottom-2 inset-x-2 text-center text-xs py-1 rounded bg-black/70 pointer-events-none" data-testid="pick-hint">💧 Tippe auf die Farbe, die du ändern willst</div>}
          {err && <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-hot">{err}</div>}
        </div>
      </div>
      {fullscreen && (
        <button className="absolute right-3 w-11 h-11 rounded-full bg-white/15 text-xl" style={{ top: 'calc(env(safe-area-inset-top) + 8px)' }} onClick={() => useUI.getState().setFullscreen(false)} aria-label="Vollbild beenden">✕</button>
      )}
    </div>
  );
}
