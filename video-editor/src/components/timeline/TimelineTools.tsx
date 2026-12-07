// Kleine Werkzeugleiste über der Timeline: Auswahl/Roll/Slip/Slide, Mehrfachauswahl, Marker, In/Out
import { useUI } from '../../store/uiStore';
import { useProject } from '../../store/projectStore';
import { addMarker, setRangePoint } from '../../store/timelineActions';
import { alignClips } from '../../timeline/tracks';
import { toast } from '../../store/uiStore';
import { haptic } from '../../ui/haptics';
import { Icon } from '../../ui/icons';

const TOOLS = [
  { id: 'select', icon: '↖', label: 'Auswahl (V)' },
  { id: 'roll', icon: '⇹', label: 'Roll: Schnittpunkt verschieben (N)' },
  { id: 'slip', icon: '⇆', label: 'Slip: anderer Ausschnitt (Y)' },
  { id: 'slide', icon: '⇄', label: 'Slide: zwischen Nachbarn schieben (U)' },
] as const;

export default function TimelineTools() {
  const tool = useUI((s) => s.tool);
  const multi = useUI((s) => s.multi);
  const n = useProject((s) => s.selectedIds.length);
  const snap = useUI((s) => s.snap);
  const align = (mode: 'start' | 'chain') => {
    const st = useProject.getState();
    let okk = false;
    st.commit((d) => { okk = alignClips(d, st.selectedIds, mode); });
    toast(okk ? (mode === 'start' ? 'Clips beginnen jetzt gleichzeitig' : 'Clips stehen jetzt lückenlos hintereinander') : 'Geht nicht: Clips würden sich überlappen (Hauptspur wird nicht verschoben)', okk ? 'ok' : 'error');
  };
  return (
    <div className="flex items-center gap-0.5 px-1 h-9 shrink-0 bg-ink-900 border-t border-ink-800 overflow-x-auto scroll-thin" data-testid="timeline-tools">
      {TOOLS.map((t) => (
        <button key={t.id} title={t.label} aria-label={t.label} data-testid={`tool-mode-${t.id}`}
          className={`w-8 h-8 rounded-md text-sm ${tool === t.id ? 'bg-ink-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          onClick={() => { haptic('tap'); useUI.getState().setTool(t.id); }}><Icon id={`tool-${t.id}`} size={16} className="mx-auto" /></button>
      ))}
      <span className="w-px bg-ink-600 mx-0.5" />
      <button title="Mehrfachauswahl" aria-label="Mehrfachauswahl" data-testid="multi-toggle"
        className={`h-8 px-1.5 rounded-md text-xs ${multi ? 'bg-accent text-ink-950 font-bold' : 'text-slate-300'}`}
        onClick={() => { const m = !multi; useUI.getState().setMulti(m); if (!m && n > 1) useProject.getState().select(null); }}>☑{multi && n ? ` ${n}` : ''}</button>
      {multi && n > 1 && <>
        <button title="Gleichzeitig beginnen lassen" aria-label="Gleichzeitig beginnen" data-testid="align-start" className="h-8 px-1.5 rounded-md text-xs text-slate-300 whitespace-nowrap" onClick={() => align('start')}><Icon id="align-start" size={15} className="inline -mt-0.5" /> Start</button>
        <button title="Lückenlos hintereinander" aria-label="Hintereinander" data-testid="align-chain" className="h-8 px-1.5 rounded-md text-xs text-slate-300 whitespace-nowrap" onClick={() => align('chain')}><Icon id="align-chain" size={15} className="inline -mt-0.5" /> Kette</button>
      </>}
      <button title={`Einrasten ${snap ? 'an' : 'aus'} (Shift+S)`} aria-label="Einrasten" aria-pressed={snap} data-testid="snap-toggle"
        className={`w-8 h-8 rounded-md text-sm ${snap ? 'text-slate-100 bg-ink-700' : 'text-slate-500 line-through'}`} onClick={() => { useUI.getState().setSnap(!snap); toast(snap ? 'Einrasten aus' : 'Einrasten an'); }}><Icon id="magnet" size={16} className="mx-auto" /></button>
      <button title="Marker setzen (M) – Marker antippen für Notiz" aria-label="Marker setzen" data-testid="add-marker" className="w-8 h-8 rounded-md text-sm text-[#c9a74a]" onClick={() => addMarker()}>◆</button>
      <button title="In-Punkt (I)" aria-label="In-Punkt" data-testid="set-in" className="w-7 h-8 rounded-md text-xs text-slate-300 font-bold" onClick={() => setRangePoint('in')}>I</button>
      <button title="Out-Punkt (O)" aria-label="Out-Punkt" data-testid="set-out" className="w-7 h-8 rounded-md text-xs text-slate-300 font-bold" onClick={() => setRangePoint('out')}>O</button>
    </div>
  );
}
