import { useState } from 'react';
import { deviceCheck, type CheckRow } from '../library/deviceCheck';

const ICON = { ok: '✓', warn: '⚠️', bad: '✗' } as const;
const COLOR = { ok: 'text-ok', warn: 'text-warn', bad: 'text-hot' } as const;

/** Geräte-Check im Download-Center: echte Messwerte statt Rätselraten */
export default function DeviceCheck() {
  const [rows, setRows] = useState<CheckRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { setRows(await deviceCheck()); } finally { setBusy(false); } };
  return (
    <div className="panel p-3 space-y-2" data-testid="device-check">
      <div className="flex items-center gap-2">
        <b className="flex-1">🩺 Geräte-Check</b>
        <button className="opt" disabled={busy} onClick={run} data-testid="device-check-run">{busy ? 'Prüfe …' : rows ? 'Neu prüfen' : 'Prüfen'}</button>
      </div>
      {!rows && <p className="text-xs text-slate-400">Prüft Speicher, Platz, Grafikchip und Export auf diesem Gerät – hilfreich, wenn ein Download oder Export nicht klappt.</p>}
      {rows && (
        <ul className="text-sm space-y-1" data-testid="device-check-rows">
          {rows.map((r) => (
            <li key={r.id} className="flex gap-2" data-testid={`dc-${r.id}`} data-level={r.level}>
              <span className={`w-5 shrink-0 ${COLOR[r.level]}`}>{ICON[r.level]}</span>
              <span><b>{r.label}:</b> <span className="text-slate-300">{r.text}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
