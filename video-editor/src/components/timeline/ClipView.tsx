import { memo } from 'react';
import type { Clip } from '../../types';
import { getAsset } from '../../engine/assets';
import { useFileUrl } from '../../hooks/useFileUrl';
import { TRANSITIONS } from '../../engine/effects';
import { activeFx } from '../../engine/activeFx';
import { useProject } from '../../store/projectStore';
import { useUI } from '../../store/uiStore';

interface Props { c: Clip; zoom: number; left: number; lane: number; h: number; color: string; selected: boolean; lifted: boolean }

function ClipView({ c, zoom, left, lane, h, color, selected, lifted }: Props) {
  const a = getAsset(c.assetId);
  const thumb = useFileUrl(a?.thumbPath ?? (a?.kind === 'image' ? a.path : undefined));
  const w = Math.max(8, c.duration * zoom);
  const tr = c.transitionIn ? TRANSITIONS.find((t) => t.type === c.transitionIn!.type) : null;
  const isAudio = c.track === 'voice' || c.track === 'music' || c.track === 'sfx';
  const badges = [c.speed !== 1 && `${c.speed}×`, c.reverse && '⟲', c.keyframes?.length && '◆', c.effect && c.effect !== 'none' && '✦', c.filter && c.filter !== 'none' && '◐', c.voiceFx && c.voiceFx !== 'none' && '🎚'].filter(Boolean);
  const fx = activeFx(c);
  const fxOn = fx.filter((x) => x.on).length;
  return (
    <div data-clip={c.id} data-testid={`clip-${c.track}`}
      className={`absolute transition-[box-shadow,transform] duration-100 ${lifted ? 'z-30 scale-[1.04] shadow-[0_8px_24px_rgba(0,0,0,0.7)]' : selected ? 'z-20' : 'z-10'}`}
      style={{ left, width: w, top: 3 + lane * h, height: h - 4 }}>
      <div className={`absolute inset-0 rounded-md overflow-hidden ${selected ? 'ring-2 ring-white' : 'ring-1 ring-black/40'}`} style={c.text ? { background: `linear-gradient(180deg, ${color}99, ${color}66)`, borderLeft: `3px solid ${color}` } : { background: color + '33', borderLeft: `3px solid ${color}` }}>
        {thumb && !isAudio && (
          <div className="absolute inset-0 opacity-75 pointer-events-none" style={{ backgroundImage: `url(${thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
        )}
        {isAudio && a?.peaks && <ClipWave c={c} peaks={a.peaks} dur={a.duration ?? c.duration} color={color} />}
        <div className={`absolute inset-x-1 font-semibold truncate pointer-events-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)] ${c.text ? 'inset-y-0 flex items-center text-[11px] text-white px-1' : 'top-0.5 text-[10px]'}`}>
          {c.text ? <><span className="mr-1 px-1 rounded bg-black/30 text-[9px] font-bold shrink-0">T</span><span className="truncate">{c.text.content}</span></> : c.track === 'adjust' ? '✦ Effekt-Ebene' : a?.title ?? '(fehlt)'}
          {badges.length > 0 && <span className="ml-1 text-slate-300">{badges.join(' ')}</span>}
        </div>
        {c.fadeIn > 0 && <div className="absolute left-0 top-0 bottom-0 pointer-events-none" style={{ width: c.fadeIn * zoom, background: 'linear-gradient(to right, rgba(0,0,0,0.6), transparent)' }} />}
        {c.fadeOut > 0 && <div className="absolute right-0 top-0 bottom-0 pointer-events-none" style={{ width: c.fadeOut * zoom, background: 'linear-gradient(to left, rgba(0,0,0,0.6), transparent)' }} />}
      </div>
      {fx.length > 0 && w > 34 && (
        <button className={`absolute left-1 bottom-0.5 z-[15] px-1.5 h-[18px] rounded text-[10px] font-bold italic leading-none ${selected ? '' : 'pointer-events-none'} ${fxOn ? 'bg-slate-200 text-ink-950' : 'bg-ink-600 text-slate-400 line-through'}`}
          title={`${fxOn} von ${fx.length} Effekten aktiv – antippen zum Ein-/Ausschalten`} data-testid="fx-badge"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); useProject.getState().select(c.id); useUI.getState().setPanel('clip-fx'); }}>
          fx{fx.length > 1 ? ` ${fxOn}/${fx.length}` : ''}
        </button>
      )}
      {tr && <div className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 grid place-items-center text-[11px] bg-white text-ink-950 rounded pointer-events-none z-10" title={tr.label}>{tr.icon}</div>}
      {selected && (
        <>
          {/* Große Griffe (≥ 44 px Trefferfläche) */}
          <div data-handle="l" className="absolute -left-4 top-0 bottom-0 w-8 touch-none flex justify-end" data-testid="handle-l">
            <div data-handle="l" className="w-3.5 h-full bg-white rounded-l grid place-items-center text-ink-950 text-[9px]">❮</div>
          </div>
          <div data-handle="r" className="absolute -right-4 top-0 bottom-0 w-8 touch-none" data-testid="handle-r">
            <div data-handle="r" className="w-3.5 h-full bg-white rounded-r grid place-items-center text-ink-950 text-[9px]">❯</div>
          </div>
        </>
      )}
    </div>
  );
}
export default memo(ClipView);

function ClipWave({ c, peaks, dur, color }: { c: Clip; peaks: number[]; dur: number; color: string }) {
  const n = peaks.length;
  const from = Math.floor((c.inPoint / dur) * n);
  const to = Math.min(n, Math.ceil(((c.inPoint + c.duration * c.speed) / dur) * n));
  const slice = peaks.slice(from, Math.max(from + 1, to));
  return (
    <svg viewBox={`0 0 ${slice.length} 20`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none opacity-80">
      {slice.map((p, i) => <rect key={i} x={i} width={0.8} y={10 - p * 9 * Math.min(1, c.volume)} height={Math.max(0.4, p * 18 * Math.min(1, c.volume))} fill={color} />)}
    </svg>
  );
}
