// Eigene Tempo-Keyframes: Punkte gleichmäßig über den Clip, jeder Punkt nach oben (schneller) / unten (langsamer) ziehen
import { useRef } from 'react';
import { useProject } from '../../store/projectStore';

const MAX = 4, MIN = 0.1;
const X = (i: number, n: number) => 8 + (i / (n - 1)) * 84, Y = (v: number) => 54 - (v / MAX) * 48;

export default function SpeedPointsEditor({ pts, onChange }: { pts: number[]; onChange: (p: number[], live: boolean) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const n = pts.length;
  const move = (e: React.PointerEvent) => {
    if (drag.current === null) return;
    const r = svg.current!.getBoundingClientRect();
    const vy = ((e.clientY - r.top) / r.height) * 60;
    let v = ((54 - vy) / 48) * MAX;
    v = Math.max(MIN, Math.min(MAX, Math.round(v * 20) / 20));
    if (Math.abs(v - 1) < 0.06) v = 1; // bei 1× einrasten
    const next = [...pts]; next[drag.current] = v;
    onChange(next, true);
  };
  const end = () => { if (drag.current !== null) { drag.current = null; useProject.getState().undoIfUnchanged(); } };
  return (
    <div className="flex flex-col gap-1.5" data-testid="speed-pts">
      <svg ref={svg} viewBox="0 0 100 60" className="w-full max-w-sm h-32 rounded-lg bg-ink-900 touch-none select-none" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <line x1="8" x2="92" y1={Y(1)} y2={Y(1)} stroke="#475569" strokeWidth="0.4" strokeDasharray="2 2" />
        <text x="1" y={Y(1) + 1.5} fontSize="4" fill="#64748b">1×</text>
        <polyline fill="none" stroke="#f8fafc" strokeWidth="1" points={pts.map((v, i) => `${X(i, n)},${Y(v)}`).join(' ')} />
        {pts.map((v, i) => (
          <circle key={i} cx={X(i, n)} cy={Y(v)} r="3.2" fill="#f59e0b" stroke="#0f172a" strokeWidth="0.8" data-testid={`speed-pt-${i}`} style={{ cursor: 'ns-resize' }}
            onPointerDown={(e) => { svg.current?.setPointerCapture(e.pointerId); drag.current = i; useProject.getState().beginGesture(); }} />
        ))}
      </svg>
      <div className="flex gap-1.5 flex-wrap items-center">
        <button className="opt !min-h-[32px] !text-xs" disabled={n >= 8} data-testid="speed-pt-add" onClick={() => onChange(resample(pts, n + 1), false)}>＋ Punkt</button>
        <button className="opt !min-h-[32px] !text-xs" disabled={n <= 2} data-testid="speed-pt-del" onClick={() => onChange(resample(pts, n - 1), false)}>－ Punkt</button>
        <button className="opt !min-h-[32px] !text-xs" onClick={() => onChange(pts.map(() => 1), false)}>⟲ Alle 1×</button>
        <code className="text-[11px] text-slate-400" data-testid="speed-pts-val">{pts.map((v) => v.toFixed(2) + '×').join(' · ')}</code>
      </div>
      <p className="text-[11px] text-slate-500">Punkt hoch = schneller, runter = langsamer (Zeitlupe). Der Clip behält seine Länge; Ton folgt dem Tempo.</p>
    </div>
  );
}

/** Kurve auf n Punkte umrechnen (Form bleibt erhalten) */
export function resample(p: number[], n: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const x = (i / (n - 1)) * (p.length - 1), j = Math.min(p.length - 2, Math.floor(x));
    return Math.round((p[j] + (p[j + 1] - p[j]) * (x - j)) * 100) / 100;
  });
}
