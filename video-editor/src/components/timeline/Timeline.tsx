// Touch-Timeline im CapCut-Stil: Abspielkopf fest in der Mitte, Wischen = Spulen.
// Tippen = auswählen · Griffe ziehen = kürzen · Long-Press = anheben & verschieben (loslassen ohne Bewegung = Menü)
// Zwei Finger = Zoom · Einrasten an Abspielkopf/Clipkanten mit Haptik.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useProject, projectDuration } from '../../store/projectStore';
import { usePro } from '../../ui/proStore';
import { dropTargetAt, dropAsset } from '../../ui/dragMedia';
import { importFiles } from '../../library/importer';
import { useUI, toast } from '../../store/uiStore';
import { TRACKS, type Clip, type TrackKind } from '../../types';
import { loadAssets } from '../../engine/assets';
import { sourceInfo, addAsset } from '../../store/actions';
import { pause, skimAt } from '../../engine/player';
import * as L from '../../timeline/logic';
import { haptic } from '../../ui/haptics';
import { fmtTime } from '../format';
import ClipView from './ClipView';
import * as TK from '../../timeline/tracks';
import TrackMenu from './TrackMenu';
import { Icon } from '../../ui/icons';
import { editMarker } from '../../store/timelineActions';

const RULER_H = 22;
const SIZE_K = { S: 0.65, M: 1, L: 1.7 } as const;
const laneH = (k: TrackKind, size?: 'S' | 'M' | 'L') => Math.round((k === 'video' ? 54 : 34) * SIZE_K[size ?? 'M']);
const LONG_PRESS_MS = 380;
const SHORT: Record<TrackKind, string> = { text: 'T', adjust: 'FX', overlay: 'O', video: 'V', voice: 'VO', music: 'M', sfx: 'SFX' };

type Mode = 'pending' | 'move' | 'trimL' | 'trimR' | 'scrub';
interface Gesture {
  mode: Mode; id?: string; pointerId: number; x0: number; y0: number; grab: number; orig?: Clip; group?: Record<string, number>;
  /** Nachbarn für Roll/Slide (Originalzustand) */
  prev?: Clip; next?: Clip;
  moved: boolean; timer?: number; snapped: boolean; mouse: boolean;
}

export default function Timeline() {
  const project = useProject((s) => s.project);
  const zoom = useProject((s) => s.zoom);
  const time = useProject((s) => s.time);
  const selectedId = useProject((s) => s.selectedId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const g = useRef<Gesture | null>(null);
  /** Erwartete Scroll-Position nach programmatischem Setzen (Scroll-Events dazu ignorieren) */
  const expected = useRef<number | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [trackMenu, setTrackMenu] = useState<{ kind: TrackKind; lane: number; x: number; y: number } | null>(null);
  const selectedIds = useProject((s) => s.selectedIds);
  const tool = useUI((s) => s.tool);
  const [viewW, setViewW] = useState(390);
  const clips = project?.data.clips ?? [];
  const dur = project ? projectDuration(project.data) : 0;
  const pad = viewW / 2;

  useEffect(() => { loadAssets(clips.map((c) => c.assetId)); }, [clips]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Alle Spuren immer sichtbar (stabiles Layout beim Ziehen); leere Spuren schmal.
  // Bildspuren: höhere Nummer steht oben (liegt vorne), Tonspuren: A1 oben, darunter A2 …
  const pro = usePro((s) => s.pro);
  const rows = useMemo(() => {
    if (!project) return [];
    const d = project.data;
    const out: { kind: TrackKind; lane: number; label: string; color: string; audio: boolean; n: number }[] = [];
    for (const t of TRACKS) {
      // Effekt-Spur nur zeigen, wenn benutzt (oder im Profi-Modus) – hält die Timeline für Einsteiger übersichtlich
      if (t.kind === 'adjust' && !pro && !d.clips.some((c) => c.track === 'adjust')) continue;
      const n = TK.laneCount(d, t.kind);
      const lanes = Array.from({ length: n }, (_, i) => i);
      for (const lane of t.audio ? lanes : lanes.reverse()) out.push({ kind: t.kind, lane, label: t.label, color: t.color, audio: t.audio, n });
    }
    return out;
  }, [project, pro]);

  // Zeit → Scroll-Position (Abspielen, Zoomen, Tastatur)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = L.scrollFromTime(time, zoom);
    if (Math.abs(el.scrollLeft - target) > 0.5) {
      el.scrollLeft = target;
      expected.current = el.scrollLeft; // tatsächlicher (ggf. begrenzter) Wert
    }
  }, [time, zoom, viewW]);

  // Scrollen → Zeit (Wischen spult)
  const onScroll = () => {
    const el = scrollRef.current!;
    if (expected.current !== null && Math.abs(el.scrollLeft - expected.current) < 1) { expected.current = null; return; }
    expected.current = null;
    const st = useProject.getState();
    if (st.playing) pause();
    st.setTime(L.timeFromScroll(el.scrollLeft, st.zoom));
  };

  const timeAt = (clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return (clientX - r.left + el.scrollLeft - pad) / useProject.getState().zoom;
  };

  // ── Zwei-Finger-Zoom + Scroll-Sperre während Ziehen (nicht-passive Touch-Listener) ──
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let pinch: { d0: number; z0: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = { d0: dist(e.touches), z0: useProject.getState().zoom };
        cancelPending();
      }
    };
    const tm = (e: TouchEvent) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        useProject.getState().setZoom(L.clampZoom((pinch.z0 * dist(e.touches)) / pinch.d0));
        return;
      }
      const m = g.current?.mode;
      // Pencil (erzeugt auch Touch-Ereignisse): schon beim Ansetzen auf einem Clip nicht scrollen
      if (m === 'move' || m === 'trimL' || m === 'trimR' || (m === 'pending' && g.current?.mouse) || m === 'scrub') e.preventDefault();
    };
    const te = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
    const gs = (e: Event) => e.preventDefault(); // Safari: Seiten-Zoom verhindern
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const s = useProject.getState();
      s.setZoom(L.clampZoom(s.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    };
    el.addEventListener('touchstart', ts, { passive: true });
    el.addEventListener('touchmove', tm, { passive: false });
    el.addEventListener('touchend', te);
    el.addEventListener('gesturestart', gs as any);
    el.addEventListener('gesturechange', gs as any);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', ts);
      el.removeEventListener('touchmove', tm);
      el.removeEventListener('touchend', te);
      el.removeEventListener('gesturestart', gs as any);
      el.removeEventListener('gesturechange', gs as any);
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  function cancelPending() {
    const cur = g.current;
    if (cur?.timer) clearTimeout(cur.timer);
    if (cur?.mode === 'pending') g.current = null;
  }

  const startDrag = (cur: Gesture, mode: 'move' | 'trimL' | 'trimR') => {
    cur.mode = mode;
    useProject.getState().beginGesture();
    if (mode === 'move') { setLifted(cur.id!); haptic('heavy'); }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button > 0 || g.current) return;
    const target = e.target as HTMLElement;
    // Apple Pencil verhält sich wie eine Maus: sofort ziehen/trimmen, kein langes Drücken nötig
    const mouse = e.pointerType === 'mouse' || e.pointerType === 'pen';
    if (mouse && target.closest('[data-ruler]')) {
      g.current = { mode: 'scrub', pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, grab: 0, moved: false, snapped: false, mouse };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      useProject.getState().setTime(Math.max(0, timeAt(e.clientX)));
      return;
    }
    const clipEl = target.closest('[data-clip]') as HTMLElement | null;
    if (!clipEl) return;
    const id = clipEl.dataset.clip!;
    const c = clips.find((x) => x.id === id);
    if (!c) return;
    const pd = useProject.getState().project!.data;
    if (TK.clipTrackState(pd, c).locked) { haptic('tap'); return; } // gesperrte Spur
    // Mehrfachauswahl: ⇧/⌘-Klick (Maus/Trackpad) oder Mehrfach-Modus (Touch)
    if ((mouse && (e.shiftKey || e.metaKey || e.ctrlKey)) || useUI.getState().multi) { useProject.getState().toggleSelect(id); haptic('tap'); return; }
    const handle = target.dataset.handle;
    const sel = useProject.getState().selectedIds;
    const group = L.groupStarts(pd, c);
    if (sel.length > 1 && sel.includes(id)) for (const x of pd.clips) if (x.id !== id && sel.includes(x.id) && !TK.clipTrackState(pd, x).locked) group[x.id] = x.start;
    const nb = TK.mainNeighbors(pd, id);
    const cur: Gesture = { mode: 'pending', id, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, grab: timeAt(e.clientX) - c.start, orig: { ...c }, group: Object.keys(group).length ? group : undefined, prev: nb.prev && { ...nb.prev }, next: nb.next && { ...nb.next }, moved: false, snapped: false, mouse };
    g.current = cur;
    if (handle && id === selectedId) {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      startDrag(cur, handle === 'l' ? 'trimL' : 'trimR');
      return;
    }
    if (!mouse) {
      cur.timer = window.setTimeout(() => {
        if (g.current === cur && cur.mode === 'pending') {
          if (!useProject.getState().selectedIds.includes(id)) useProject.getState().select(id);
          startDrag(cur, 'move');
        }
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    // Pencil schwebt (ohne Berührung): Vorschau an dieser Stelle + Linie
    if (e.pointerType === 'pen' && e.buttons === 0 && !g.current) {
      const t = Math.max(0, Math.min(dur, timeAt(e.clientX)));
      setHover(t); skimAt(t);
      return;
    }
    const cur = g.current;
    if (!cur || e.pointerId !== cur.pointerId) return;
    if (cur.mode === 'scrub') { useProject.getState().setTime(Math.max(0, timeAt(e.clientX))); return; }
    const dist = Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0);
    if (cur.mode === 'pending') {
      if (dist < 8) return;
      if (cur.mouse) {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        if (!useProject.getState().selectedIds.includes(cur.id!)) useProject.getState().select(cur.id!);
        startDrag(cur, 'move');
      } else { cancelPending(); return; } // Finger bewegt → normales Scrollen
    }
    if (dist >= 4) cur.moved = true;
    if (!cur.moved) return;
    const st = useProject.getState();
    const o = cur.orig!;
    const info = sourceInfo(o);
    const opts = { points: L.snapPoints(st.project!.data, st.time, o.id), tolerance: useUI.getState().snap ? 12 / st.zoom : 0, info };
    let snapped = false;
    const tl = useUI.getState().tool;
    const dx = timeAt(e.clientX) - cur.grab - o.start;
    st.live((d) => {
      if (cur.mode === 'move' && tl === 'slip') {
        TK.slipClip(d, o.id, o, dx, info);
      } else if (cur.mode === 'move' && tl === 'slide' && o.track === 'video' && cur.prev && cur.next) {
        TK.slideClip(d, o.id, { c: o, prev: cur.prev, next: cur.next }, dx, { prev: sourceInfo(cur.prev), next: sourceInfo(cur.next) });
      } else if (cur.mode === 'move') {
        const row = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-row]') as HTMLElement | null;
        const [rk, rl] = (row?.dataset.row ?? '').split(':');
        const kind = (rk || undefined) as TrackKind | undefined;
        snapped = L.moveClip(d, o.id, o, dx, { ...opts, track: kind });
        const c = d.clips.find((x) => x.id === o.id);
        if (c && kind && c.track === kind && rl !== undefined && !TK.trackState(d, kind, Number(rl)).locked) c.lane = kind === 'video' ? 0 : Number(rl);
        if (cur.group) L.moveGroup(d, o.id, o.start, cur.group);
      } else if (cur.mode === 'trimL' && tl === 'roll' && o.track === 'video' && cur.prev) {
        TK.rollEdit(d, cur.prev.id, o.id, cur.prev, o, timeAt(e.clientX) - o.start, sourceInfo(cur.prev), info);
      } else if (cur.mode === 'trimR' && tl === 'roll' && o.track === 'video' && cur.next) {
        TK.rollEdit(d, o.id, cur.next.id, o, cur.next, timeAt(e.clientX) - (o.start + o.duration), info, sourceInfo(cur.next));
      } else if (cur.mode === 'trimL') {
        snapped = L.trimLeft(d, o.id, o, timeAt(e.clientX) - o.start, opts);
      } else if (cur.mode === 'trimR') {
        snapped = L.trimRight(d, o.id, o, timeAt(e.clientX) - (o.start + o.duration), opts);
      }
    });
    if (snapped && !cur.snapped) haptic('tick');
    cur.snapped = snapped;
  };

  /** Zeitpunkt der letzten Clip-Geste – der anschließende Klick soll die Auswahl nicht aufheben */
  const gestureEnd = useRef(0);
  const lastTap = useRef({ id: '', at: 0 });
  const onPointerUp = (e: React.PointerEvent) => {
    const cur = g.current;
    if (!cur || e.pointerId !== cur.pointerId) return;
    if (cur.timer) clearTimeout(cur.timer);
    g.current = null;
    gestureEnd.current = Date.now();
    setLifted(null);
    const st = useProject.getState();
    if (cur.mode === 'pending') {
      // Kurzes Tippen → auswählen / abwählen
      if (e.type === 'pointerup') {
        // Doppeltipp auf einen Text-Clip → großes Eingabefeld
        const prev = lastTap.current;
        lastTap.current = { id: cur.id!, at: Date.now() };
        const tc = st.project?.data.clips.find((c) => c.id === cur.id);
        if (tc?.text && prev.id === cur.id && Date.now() - prev.at < 400) {
          st.select(cur.id!); useUI.getState().setTextEdit(cur.id!); haptic('tap'); lastTap.current = { id: '', at: 0 };
          return;
        }
        st.select(cur.id === st.selectedId && st.selectedIds.length <= 1 ? null : cur.id!);
        haptic('tap');
      }
      return;
    }
    if (cur.mode === 'move' && !cur.moved) {
      // Long-Press ohne Bewegung → Kontextmenü
      useUI.getState().setMenuClip({ id: cur.id!, x: e.clientX, y: e.clientY, at: Date.now() });
      st.undoIfUnchanged();
      return;
    }
    if (!cur.moved) { st.undoIfUnchanged(); return; }
    st.live((d) => { L.packMainTrack(d); TK.settleLanes(d, cur.id); });
  };

  const onBackgroundTap = (e: React.MouseEvent) => {
    // Tippen auf eine freie Stelle (neben Clips, unter den Spuren) hebt die Auswahl auf – die weißen Griffe verschwinden
    const el = e.target as HTMLElement;
    if (Date.now() - gestureEnd.current < 400) return;
    if (el.closest('[data-clip], [data-ruler], button, [data-handle], input, select')) return;
    if (useUI.getState().multi) return;
    useProject.getState().select(null);
  };

  if (!project) return null;
  const step = L.rulerStep(zoom);
  const contentW = Math.max(dur + 4, time + 4, 10) * zoom;
  const ticks: number[] = [];
  for (let t = 0; t * zoom <= contentW + pad; t += step) ticks.push(t);

  return (
    <div className="relative flex-1 min-h-0 bg-ink-950 select-none" data-testid="timeline-wrap"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
      onDrop={async (e) => {
        // Dateien aus „Dateien“/Finder direkt in die Timeline: importieren und an der Stelle einfügen
        const files = Array.from(e.dataTransfer.files || []);
        if (!files.length) return;
        e.preventDefault();
        const x = e.clientX, y = e.clientY;
        toast(`Importiere ${files.length} Datei(en) …`);
        try {
          const assets = await importFiles(files, 'auto');
          let at: number | undefined;
          for (const a of assets) {
            const t = dropTargetAt(x, y, a);
            if (t) { if (at !== undefined && t.track === 'video') t.time = at; dropAsset(a, t); const c = useProject.getState().project?.data.clips.find((k) => k.id === useProject.getState().selectedId); at = c ? c.start + c.duration : undefined; }
            else addAsset(a);
          }
        } catch (err: any) { toast(String(err?.message || err), 'error'); }
      }}>
      <div ref={scrollRef} onScroll={onScroll}
        className="absolute inset-0 overflow-x-auto overflow-y-auto scroll-thin overscroll-contain"
        style={{ touchAction: 'pan-x pan-y' }}
        onPointerDown={(e) => { if (hover !== null) { setHover(null); skimAt(null); } onPointerDown(e); }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onPointerLeave={() => { if (hover !== null) { setHover(null); skimAt(null); } }}
        onContextMenu={(e) => {
          // Rechtsklick (Trackpad/Maus) auf einen Clip → Kontextmenü wie beim langen Drücken
          const el = (e.target as HTMLElement).closest('[data-clip]') as HTMLElement | null;
          if (!el) return;
          e.preventDefault();
          const id = el.dataset.clip!;
          const st = useProject.getState();
          if (!st.selectedIds.includes(id)) st.select(id);
          useUI.getState().setMenuClip({ id, x: e.clientX, y: e.clientY, at: Date.now() - 1000 });
        }}
        onClick={onBackgroundTap} data-testid="timeline" data-zoom={zoom} data-time={time.toFixed(3)}>
        <div style={{ width: contentW + pad * 2, paddingLeft: pad, paddingRight: pad, position: 'relative' }}>
          <div data-ruler className="sticky top-0 z-[28] bg-ink-950/95" style={{ height: RULER_H }}>
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full border-l border-ink-600 text-[10px] text-slate-500 pl-1 leading-[22px]" style={{ left: t * zoom }} data-tick={t}>
                {fmtTime(t)}{t % 1 ? '.5' : ''}
              </div>
            ))}
            {(project.data.markers ?? []).map((m) => (
              <button key={m.id} className="absolute top-0 -translate-x-1/2 h-[22px] flex items-center gap-1 group" style={{ left: m.t * zoom }} title={m.label} data-testid="marker" aria-label={`Marker: ${m.label ?? ''}`}
                onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); editMarker(m.id); }}>
                <span className="w-2.5 h-2.5 rotate-45 shrink-0" style={{ background: m.color ?? '#c9a74a' }} />
                {m.label && !/^Marker \d+$/.test(m.label) && zoom > 20 && <span className="text-[10px] text-slate-300 bg-ink-900/90 px-1 rounded max-w-[140px] truncate" data-testid="marker-note">{m.label}</span>}
              </button>
            ))}
          </div>
          {project.data.range && (project.data.range.in !== undefined || project.data.range.out !== undefined) && (
            <div className="absolute z-[4] pointer-events-none bg-accent/10 border-x-2 border-accent/70" data-testid="range"
              style={{ top: 0, bottom: 0, left: pad + (project.data.range.in ?? 0) * zoom, width: Math.max(2, ((project.data.range.out ?? dur) - (project.data.range.in ?? 0)) * zoom) }} />
          )}
          {rows.map((tr) => {
            const ts = TK.trackState(project.data, tr.kind, tr.lane);
            const cs = clips.filter((c) => c.track === tr.kind && TK.laneOf(c) === tr.lane);
            const lh = laneH(tr.kind, ts.size);
            const h = !cs.length && tr.n === 1 && tr.kind !== 'video' && !ts.size ? 30 : lh + 6;
            const gaps = tr.kind === 'video' || ts.locked ? [] : TK.findGaps(project.data, tr.kind, tr.lane, 0.2);
            const name = ts.name || (tr.n > 1 || tr.lane > 0 ? `${tr.label} ${tr.lane + 1}` : tr.label);
            return (
              <div key={`${tr.kind}:${tr.lane}`} data-row={`${tr.kind}:${tr.lane}`} className={`relative border-b border-ink-800 ${lifted ? 'bg-ink-900/60' : ''} ${ts.hidden ? 'opacity-40' : ''} ${ts.locked ? 'bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgba(255,255,255,0.03)_8px_16px)]' : ''}`} style={{ height: h, marginLeft: -pad, width: `calc(100% + ${pad * 2}px)` }}>
                <button className="sticky left-0 z-[25] float-left w-[30px] sm:w-[96px] h-full flex flex-col sm:flex-row sm:justify-start sm:px-1.5 items-center justify-center gap-0.5 sm:gap-1 bg-ink-900 border-r border-ink-700 text-[9px] sm:text-[11px] font-medium tracking-wide text-slate-400 hover:text-slate-200 hover:bg-ink-800 transition-colors overflow-hidden" style={{ boxShadow: `inset 2px 0 0 ${tr.color}` }} title={name} aria-label={`Spur ${name}`}
                  onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setTrackMenu({ kind: tr.kind, lane: tr.lane, x: e.clientX, y: e.clientY }); }} data-testid={`track-${tr.kind}-${tr.lane}`}>
                  <span className="sm:hidden">{`${SHORT[tr.kind]}${tr.lane + 1}`}</span>
                  <span className="hidden sm:inline truncate min-w-0">{name}</span>
                  {(ts.locked || ts.hidden || ts.muted) && <span className="leading-none shrink-0 flex gap-0.5 text-slate-500">{ts.locked && <Icon id="lock" size={11} />}{ts.hidden && <Icon id="hidden" size={11} />}{ts.muted && <Icon id="muted" size={11} />}</span>}
                </button>
                {gaps.map((gp) => (
                  <button key={gp.start} className="absolute z-[6] top-1 bottom-1 rounded border border-dashed border-ink-500/70 bg-ink-800/30 hover:bg-ink-700/50 text-[10px] text-slate-500 grid place-items-center overflow-hidden" style={{ left: pad + gp.start * zoom, width: Math.max(4, (gp.end - gp.start) * zoom) }}
                    title={`Lücke ${(gp.end - gp.start).toFixed(1)} s – antippen zum Schließen`} aria-label="Lücke schließen" data-testid="gap"
                    onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useProject.getState().commit((d) => { const n = TK.closeGap(d, tr.kind, tr.lane, gp.start); if (n) toast(`Lücke (${n.toFixed(1)} s) geschlossen`, 'ok'); }); }}>
                    {(gp.end - gp.start) * zoom > 40 ? '⇤ schließen' : ''}
                  </button>
                ))}
                {cs.map((c) => (
                  <ClipView key={c.id} c={c} zoom={zoom} left={pad + c.start * zoom} lane={0} h={lh} color={tr.color} selected={c.id === selectedId || selectedIds.includes(c.id)} lifted={c.id === lifted} />
                ))}
              </div>
            );
          })}
          {dur > 0 && (
            <div className="absolute top-0 bottom-0 z-[5] pointer-events-none border-l-2 border-dashed border-hot/70" style={{ left: pad + dur * zoom }} />
          )}
          {hover !== null && (
            <div className="absolute top-0 bottom-0 z-[29] pointer-events-none w-px bg-cut" style={{ left: pad + hover * zoom }} data-testid="skim-line">
              <span className="absolute top-0.5 left-1 text-[10px] px-1 rounded bg-cut text-ink-950 font-semibold whitespace-nowrap">{fmtTime(hover)}</span>
            </div>
          )}
        </div>
      </div>
      {trackMenu && <TrackMenu {...trackMenu} onClose={() => setTrackMenu(null)} />}
      {/* Fester Abspielkopf in der Mitte */}
      <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px z-30 pointer-events-none">
        <div className="w-0.5 h-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]" />
      </div>
    </div>
  );
}
