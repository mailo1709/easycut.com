// Export-Protokoll: was wann exportiert wurde (nur auf diesem Gerät), als CSV teilbar
import { useState } from 'react';
import { readLog, clearLog, logCsv, type ExportLogEntry } from '../../export/exportCenter';
import { fmtBytes } from '../../storage/persist';

export default function ExportLog({ version }: { version: number }) {
  const [list, setList] = useState<ExportLogEntry[]>(readLog);
  const [seen, setSeen] = useState(version);
  if (seen !== version) { setSeen(version); setList(readLog()); }
  const csv = () => {
    const blob = new Blob([logCsv(list)], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'easyCut Export-Protokoll.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  return (
    <details className="rounded-xl bg-ink-900 px-3 py-2" data-testid="export-log">
      <summary className="text-sm cursor-pointer">📜 <b>Protokoll</b> <span className="text-slate-400 text-xs">– {list.length ? `${list.length} Exporte` : 'noch leer'}</span></summary>
      <div className="flex flex-col gap-1.5 pt-2">
        {list.map((e) => (
          <div key={e.at + e.project + (e.file ?? '')} className="text-[11px] rounded-lg bg-ink-800 px-2 py-1.5 flex flex-wrap gap-x-2" data-testid="export-log-entry">
            <span className="text-slate-400">{new Date(e.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>
            <b>{e.project}</b>
            <span className="text-slate-400">{e.kind}</span>
            {e.ok ? (
              <span>{e.W}×{e.H} · {e.fps} fps · {e.codec?.toUpperCase()}{e.codec !== 'prores' && e.mode ? (e.mode === 'constant' ? ' CBR' : ' VBR') : ''} · {e.bytes ? fmtBytes(e.bytes) : '–'}{e.estimate ? ` (geschätzt ${fmtBytes(e.estimate)})` : ''} · {e.seconds?.toFixed(0)} s</span>
            ) : <span className="text-hot">Fehler: {e.error}</span>}
          </div>
        ))}
        {list.length > 0 && (
          <div className="flex gap-1.5">
            <button className="opt !min-h-[32px] !text-xs" onClick={csv} data-testid="export-log-csv">⬇️ Als CSV</button>
            <button className="opt !min-h-[32px] !text-xs" onClick={() => { clearLog(); setList([]); }} data-testid="export-log-clear">🗑 Leeren</button>
          </div>
        )}
        <p className="text-[11px] text-slate-500">Das Protokoll liegt nur in diesem Browser auf diesem Gerät (letzte 50 Exporte).</p>
      </div>
    </details>
  );
}
