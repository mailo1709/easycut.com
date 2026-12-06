// Kompressor je Spur im Mischpult: Spur wählen, Voreinstellung oder eigene Werte, Kennlinie als Bild
import { useState } from 'react';
import { useProject } from '../../store/projectStore';
import { mixChannels, setChannel } from '../../audio/mixActions';
import { COMP_PRESETS, DEFAULT_COMP, compCurveDb } from '../../audio/mixMath';
import type { ProjectData, TrackComp } from '../../types';

const FIELDS: { k: keyof Omit<TrackComp, 'on'>; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
  { k: 'threshold', label: 'Schwelle', min: -60, max: 0, step: 1, fmt: (v) => `${v} dB` },
  { k: 'ratio', label: 'Verhältnis', min: 1, max: 20, step: 0.5, fmt: (v) => `${v}:1` },
  { k: 'makeup', label: 'Aufholen', min: 0, max: 24, step: 0.5, fmt: (v) => `+${v} dB` },
  { k: 'attack', label: 'Ansprechzeit', min: 0.001, max: 0.2, step: 0.001, fmt: (v) => `${Math.round(v * 1000)} ms` },
  { k: 'release', label: 'Abklingzeit', min: 0.02, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 1000)} ms` },
];

function Curve({ c }: { c: Omit<TrackComp, 'on'> }) {
  // −60..0 dB Eingang → Ausgang (Achsen 60 Einheiten); Diagonale zum Vergleich
  const pts = Array.from({ length: 31 }, (_, i) => { const x = -60 + i * 2; return `${x + 60},${-Math.min(0, Math.max(-60, compCurveDb(c, x)))}`; }).join(' ');
  return (
    <svg viewBox="0 0 60 60" className="w-20 h-20 shrink-0 rounded bg-ink-900" data-testid="comp-curve" aria-label="Kennlinie">
      <line x1="0" y1="60" x2="60" y2="0" stroke="#475569" strokeWidth="0.6" strokeDasharray="2 2" />
      <line x1={c.threshold + 60} y1="0" x2={c.threshold + 60} y2="60" stroke="#64748b" strokeWidth="0.4" />
      <polyline fill="none" stroke="#f8fafc" strokeWidth="1.4" points={pts} />
    </svg>
  );
}

export default function CompSection({ d }: { d: ProjectData }) {
  const ch = mixChannels(d);
  const [sel, setSel] = useState<string | null>(null);
  const cur = ch.find((c) => c.key === sel) ?? ch[0];
  if (!cur) return null;
  const comp = cur.state.comp;
  const vals = comp ?? DEFAULT_COMP;
  const put = (p: Partial<TrackComp>, live = false) => setChannel(cur.key, { comp: { ...vals, on: comp?.on ?? true, ...p } }, live);
  return (
    <div className="rounded-xl bg-ink-700/60 p-3 flex flex-col gap-2 shrink-0" data-testid="comp-section">
      <div className="label">🗜 Kompressor je Spur</div>
      <div className="flex gap-1.5 flex-wrap">
        {ch.map((c) => (
          <button key={c.key} className={c.key === cur.key ? 'opt-on !min-h-[32px] !text-xs' : 'opt !min-h-[32px] !text-xs'} onClick={() => setSel(c.key)} data-testid={`comp-ch-${c.key}`}>
            {c.label}{c.state.comp?.on ? ' 🗜' : ''}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5 flex-wrap items-center">
        <button className={comp?.on ? 'opt-on !min-h-[32px] !text-xs' : 'opt !min-h-[32px] !text-xs'} data-testid="comp-on"
          onClick={() => setChannel(cur.key, { comp: { ...vals, on: !comp?.on } })}>{comp?.on ? 'An' : 'Aus'}</button>
        {COMP_PRESETS.map((p) => (
          <button key={p.id} className="opt !min-h-[32px] !text-xs" data-testid={`comp-preset-${p.id}`} onClick={() => setChannel(cur.key, { comp: { on: true, ...p.comp } })}>{p.label}</button>
        ))}
      </div>
      {comp?.on && (
        <div className="flex gap-3 items-start">
          <Curve c={vals} />
          <div className="flex-1 flex flex-col gap-1">
            {FIELDS.map((f) => (
              <label key={f.k} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 text-slate-400">{f.label}</span>
                <input type="range" className="flex-1" min={f.min} max={f.max} step={f.step} value={vals[f.k]} data-testid={`comp-${f.k}`}
                  onPointerDown={() => useProject.getState().beginGesture()} onPointerUp={() => useProject.getState().undoIfUnchanged()}
                  onChange={(e) => put({ [f.k]: +e.target.value }, true)} />
                <span className="tabular-nums w-16 text-right" data-testid={`comp-${f.k}-val`}>{f.fmt(vals[f.k])}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <p className="text-[11px] text-slate-500">Macht leise und laute Stellen einer Spur ähnlicher (z. B. Sprache gleichmäßiger). Wirkt beim Abspielen und im Export.</p>
    </div>
  );
}
