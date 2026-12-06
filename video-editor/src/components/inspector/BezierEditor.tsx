// Eigene Bewegungskurve für einen Keyframe: zwei Griffe ziehen (wie cubic-bezier), Vorschau als Linie
import { useRef } from 'react';
import { useProject } from '../../store/projectStore';
import { bezierEase } from '../../engine/motion';

type Bez = [number, number, number, number];
export const BEZ_PRESETS: { label: string; b: Bez }[] = [
  { label: 'Weich', b: [0.42, 0, 0.58, 1] }, { label: 'Rein', b: [0.42, 0, 1, 1] }, { label: 'Raus', b: [0, 0, 0.58, 1] },
  { label: 'Ausholen', b: [0.68, -0.55, 0.27, 1.55] }, { label: 'Schnapp', b: [0.9, 0, 0.1, 1] },
];
// y-Bereich −0,5 … 1,5 (für Über-/Unterschwingen)
const X = (x: number) => 10 + x * 80, Y = (y: number) => 70 - y * 40;

export default function BezierEditor({ value, onChange }: { value: Bez; onChange: (b: Bez, live: boolean) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const toVal = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * 100, vy = ((e.clientY - r.top) / r.height) * 100;
    const x = Math.max(0, Math.min(1, (vx - 10) / 80)), y = Math.max(-0.5, Math.min(1.5, (70 - vy) / 40));
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
  };
  const move = (e: React.PointerEvent, live: boolean) => {
    if (drag.current === null) return;
    const [x, y] = toVal(e);
    const b: Bez = [...value];
    b[drag.current * 2] = x; b[drag.current * 2 + 1] = y;
    onChange(b, live);
  };
  const path = Array.from({ length: 41 }, (_, i) => { const u = i / 40; return `${X(u)},${Y(bezierEase(value, u))}`; }).join(' ');
  const [x1, y1, x2, y2] = value;
  return (
    <div className="flex gap-3 items-start" data-testid="kf-bez">
      <svg ref={svg} viewBox="0 0 100 100" className="w-40 h-40 shrink-0 rounded-lg bg-ink-900 touch-none select-none"
        onPointerMove={(e) => move(e, true)}
        onPointerUp={(e) => { move(e, true); drag.current = null; useProject.getState().undoIfUnchanged(); }}
        onPointerCancel={() => { drag.current = null; useProject.getState().undoIfUnchanged(); }}>
        <rect x={X(0)} y={Y(1)} width="80" height="40" fill="none" stroke="#334155" strokeWidth="0.5" />
        <line x1={X(0)} y1={Y(0)} x2={X(x1)} y2={Y(y1)} stroke="#94a3b8" strokeWidth="0.8" />
        <line x1={X(1)} y1={Y(1)} x2={X(x2)} y2={Y(y2)} stroke="#94a3b8" strokeWidth="0.8" />
        <polyline fill="none" stroke="#f8fafc" strokeWidth="1.6" points={path} />
        {([0, 1] as const).map((i) => (
          <circle key={i} cx={X(value[i * 2])} cy={Y(value[i * 2 + 1])} r="5" fill={i ? '#f59e0b' : '#38bdf8'} stroke="#0f172a" strokeWidth="1"
            data-testid={`kf-bez-h${i + 1}`} style={{ cursor: 'grab' }}
            onPointerDown={(e) => { svg.current?.setPointerCapture(e.pointerId); drag.current = i; useProject.getState().beginGesture(); }} />
        ))}
      </svg>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1">
          {BEZ_PRESETS.map((p, i) => <button key={p.label} className="opt !min-h-[30px] !text-[11px]" data-testid={`kf-bez-preset-${i}`} onClick={() => onChange(p.b, false)}>{p.label}</button>)}
        </div>
        <code className="text-[11px] text-slate-400" data-testid="kf-bez-val">{value.map((v) => v.toFixed(2)).join(', ')}</code>
        <p className="text-[11px] text-slate-500">Blauen und gelben Griff ziehen. Steil = schnell, flach = langsam. Über den Rahmen hinaus = Über-/Unterschwingen.</p>
      </div>
    </div>
  );
}
