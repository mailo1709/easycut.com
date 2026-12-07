// Menü einer Spur: sperren, ausblenden, stumm, umbenennen, Spur hinzufügen/entfernen
import type { ProjectData, TrackKind } from '../../types';
import { TRACKS } from '../../types';
import { useProject } from '../../store/projectStore';
import * as TK from '../../timeline/tracks';
import { toast } from '../../store/uiStore';

export default function TrackMenu({ kind, lane, x, y, onClose }: { kind: TrackKind; lane: number; x: number; y: number; onClose: () => void }) {
  const d = useProject((s) => s.project?.data);
  if (!d) return null;
  const st = TK.trackState(d, kind, lane);
  const info = TRACKS.find((t) => t.kind === kind)!;
  const visual = !info.audio;
  const hasSound = info.audio || kind === 'video' || kind === 'overlay';
  const n = TK.laneCount(d, kind);
  const empty = !d.clips.some((c) => c.track === kind && TK.laneOf(c) === lane);
  const commit = (fn: (dd: ProjectData) => void) => { useProject.getState().commit(fn); onClose(); };
  const W = 240;
  const left = Math.min(window.innerWidth - W - 8, Math.max(8, x));
  const topY = Math.min(window.innerHeight - 330, y + 8);
  return (
    <div className="fixed inset-0 z-50" onClick={onClose} data-testid="track-menu">
      <div className="absolute panel shadow-2xl p-1.5 flex flex-col" style={{ left, top: topY, width: W }} onClick={(e) => e.stopPropagation()}>
        <div className="px-2 py-1 text-xs text-slate-400">{st.name || `${info.label} ${lane + 1}`}</div>
        <button className="opt !justify-start bg-transparent" onClick={() => commit((dd) => TK.setTrackState(dd, kind, lane, { locked: !st.locked }))} data-testid="tm-lock">{st.locked ? '🔓 Entsperren' : '🔒 Sperren'}</button>
        {visual && <button className="opt !justify-start bg-transparent" onClick={() => commit((dd) => TK.setTrackState(dd, kind, lane, { hidden: !st.hidden }))} data-testid="tm-hide">{st.hidden ? '👁 Einblenden' : '🚫 Ausblenden'}</button>}
        {hasSound && <button className="opt !justify-start bg-transparent" onClick={() => commit((dd) => TK.setTrackState(dd, kind, lane, { muted: !st.muted }))} data-testid="tm-mute">{st.muted ? '🔊 Ton an' : '🔇 Stumm'}</button>}
        <div className="flex items-center gap-1 px-2 py-1 text-xs text-slate-400">Höhe
          {(['S', 'M', 'L'] as const).map((z) => <button key={z} className={`${(st.size ?? 'M') === z ? 'opt-on' : 'opt'} !min-h-[30px] flex-1 !text-xs`} onClick={() => commit((dd) => TK.setTrackState(dd, kind, lane, { size: z === 'M' ? undefined : z }))} data-testid={`tm-size-${z}`}>{z === 'S' ? 'klein' : z === 'M' ? 'normal' : 'groß'}</button>)}
        </div>
        <button className="opt !justify-start bg-transparent" onClick={() => { const v = prompt('Name der Spur', st.name || `${info.label} ${lane + 1}`); if (v !== null) commit((dd) => TK.setTrackState(dd, kind, lane, { name: v.trim() || undefined })); else onClose(); }}>✎ Umbenennen</button>
        {kind !== 'video' && <button className="opt !justify-start bg-transparent" onClick={() => commit((dd) => { const l = TK.addLane(dd, kind); toast(`${info.label} ${l + 1} hinzugefügt`, 'ok'); })} data-testid="tm-add">＋ Neue {info.label}-Spur</button>}
        {kind !== 'video' && n > 1 && <button className="opt !justify-start bg-transparent !text-hot disabled:opacity-40" disabled={!empty} onClick={() => commit((dd) => { TK.removeLane(dd, kind, lane); })} data-testid="tm-remove">🗑 Spur entfernen{empty ? '' : ' (nicht leer)'}</button>}
      </div>
    </div>
  );
}
