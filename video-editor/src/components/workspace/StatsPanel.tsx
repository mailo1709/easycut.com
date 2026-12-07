// Statistik per Import (C2): Dashboard aus eigenen Export-Dateien – iPad zuerst
import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../db/db';
import { useLive } from '../../hooks/useLive';
import { toast } from '../../store/uiStore';
import {
  PLATFORMS, METRICS, buildRows, daysIn, fmtMetric, guessMapping, insights, metricAgg, metricLabel, periodOf, postTotal, readTable, series, total, DAY,
  type Mapping, type Platform, type StatRow,
} from '../../stats/statsCore';
import { saveImport, deleteImport } from '../../stats/stats';

const RANGES: { id: number | 'all'; label: string }[] = [{ id: 7, label: '7 Tage' }, { id: 28, label: '28 Tage' }, { id: 90, label: '90 Tage' }, { id: 365, label: '1 Jahr' }, { id: 'all', label: 'Alles' }];
const fmtD = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const pl = (id: Platform) => PLATFORMS.find((p) => p.id === id)!;

export default function StatsPanel() {
  const rows = useLive(() => db.stats.toArray(), [], [] as StatRow[]);
  const imports = useLive(() => db.statImports.orderBy('at').reverse().toArray(), [], []);
  const [range, setRange] = useState<number | 'all'>(28);
  const have = PLATFORMS.filter((p) => rows.some((r) => r.platform === p.id)).map((p) => p.id);
  const [off, setOff] = useState<Platform[]>([]);
  const shownPl = have.filter((p) => !off.includes(p));
  const metricKeys = useMemo(() => { const ks = new Set(rows.flatMap((r) => Object.keys(r.metrics))); return [...METRICS.map((m) => m.key).filter((k) => ks.has(k)), ...[...ks].filter((k) => k.startsWith('x:')).sort()]; }, [rows]);
  const [metric, setMetric] = useState('views');
  const m = metricKeys.includes(metric) ? metric : metricKeys[0] ?? 'views';
  const p = periodOf(range, rows);
  const [pending, setPending] = useState<{ file: File; sheets: { name: string; rows: string[][] }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState(false);

  return (
    <div className="flex flex-col gap-4" data-testid="stats">
      <div className="flex items-center gap-2 flex-wrap">
        <button className="btn-primary !py-3" onClick={() => fileRef.current?.click()} data-testid="stat-import">⤒ Statistik-Datei importieren</button>
        <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden data-testid="stat-input" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try { const sheets = (await readTable(f)).filter((s) => s.rows.length >= 2); if (!sheets.length) throw new Error('Keine Tabelle mit Daten gefunden'); setPending({ file: f, sheets }); }
          catch (err) { toast(`${f.name}: ${(err as Error).message}`, 'error'); }
        }} />
        <span className="text-xs text-slate-500 flex-1 min-w-[200px]">Nur Zahlen aus Dateien, die du selbst exportiert hast (CSV oder Excel). Keine Verbindung zu den Plattformen, nichts wird geschätzt.</span>
      </div>

      {pending && <ImportCard key={pending.file.name + pending.file.lastModified} file={pending.file} sheets={pending.sheets} onDone={() => setPending(null)} />}

      {!rows.length && !pending && <HowTo />}

      {rows.length > 0 && <>
        <div className="flex items-center gap-2 flex-wrap" data-testid="stat-filters">
          <div className="flex gap-1">{RANGES.map((r) => <button key={String(r.id)} className={range === r.id ? 'opt-on' : 'opt'} onClick={() => setRange(r.id)} data-testid={`stat-range-${r.id}`}>{r.label}</button>)}</div>
          <select className="field !w-auto !py-2.5" value={m} onChange={(e) => setMetric(e.target.value)} data-testid="stat-metric" aria-label="Kennzahl">
            {metricKeys.map((k) => <option key={k} value={k}>{metricLabel(k)}</option>)}
          </select>
          <div className="flex gap-1 flex-wrap">{have.map((id) => (
            <button key={id} className={off.includes(id) ? 'opt opacity-60' : 'opt'} aria-pressed={!off.includes(id)} onClick={() => setOff(off.includes(id) ? off.filter((x) => x !== id) : [...off, id])} data-testid={`stat-pl-${id}`}>
              <span className="w-3 h-3 rounded-sm inline-block" style={{ background: off.includes(id) ? 'transparent' : pl(id).color, border: `2px solid ${pl(id).color}` }} />{pl(id).label}
            </button>
          ))}</div>
          <span className="text-xs text-slate-500">{fmtD(p.from)} – {fmtD(p.to)}</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {shownPl.map((id) => {
            const t = total(rows, m, p, id);
            const pt = !t ? postTotal(rows, m, p, id) : null;
            return (
              <div key={id} className="panel p-3" data-testid={`stat-total-${id}`} data-value={t?.value ?? ''} data-change={t?.change ?? ''}>
                <div className="flex items-center gap-1.5 label"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: pl(id).color }} />{pl(id).label}</div>
                <div className="text-2xl font-bold tabular-nums">{t ? fmtMetric(m, t.value) : pt ? fmtMetric(m, pt.value) : '–'}</div>
                <div className="text-[11px] text-slate-400">
                  {!t ? (pt ? `Summe aus ${pt.posts} Beiträgen (keine Tageswerte)` : `keine Daten zu „${metricLabel(m)}“ im Zeitraum`) : <>
                    {metricAgg(m) === 'last' ? 'letzter Stand' : `Summe aus ${t.days} von ${daysIn(p)} Tagen`}
                    {t.change != null ? <span className={t.change >= 0 ? 'text-ok' : 'text-hot'}> · {t.change >= 0 ? '▲' : '▼'} {Math.abs(Math.round(t.change * 100))} % {metricAgg(m) === 'last' ? 'ggü. davor' : 'Ø pro Tag ggü. davor'}</span> : <span> · kein Vergleich (zu wenig Daten davor)</span>}
                  </>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="panel p-3 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <b className="flex-1">{metricLabel(m)} pro Tag</b>
            <button className={table ? 'opt-on !min-h-[36px] !text-xs' : 'opt !min-h-[36px] !text-xs'} onClick={() => setTable(!table)} data-testid="stat-table-toggle">▦ Tabelle</button>
          </div>
          {table ? <DayTable rows={rows} metric={m} p={p} platforms={shownPl} /> : <LineChart rows={rows} metric={m} p={p} platforms={shownPl} />}
        </div>

        <div className="grid gap-2 lg:grid-cols-2" data-testid="stat-insights">
          {shownPl.flatMap((id) => insights(rows, m, p, id).map((x) => (
            <div key={id + x.id} className={`panel p-3 ${x.tone === 'good' ? '!border-ok/50' : x.tone === 'bad' ? '!border-hot/50' : ''}`} data-testid="stat-insight" data-id={x.id}>
              <div className="flex items-center gap-1.5 text-xs text-slate-400"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: pl(id).color }} />{pl(id).label} · Grundlage: {x.basis}</div>
              <b>{x.tone === 'good' ? '↗ ' : x.tone === 'bad' ? '↘ ' : ''}{x.title}</b>
              <p className="text-sm text-slate-300">{x.text}</p>
            </div>
          )))}
        </div>

        <Posts rows={rows} metric={m} p={p} platforms={shownPl} />
      </>}

      {imports.length > 0 && (
        <details className="panel p-3" data-testid="stat-imports">
          <summary className="cursor-pointer font-semibold">Importierte Dateien ({imports.length})</summary>
          <div className="flex flex-col gap-1.5 mt-2">
            {imports.map((im) => (
              <div key={im.id} className="flex items-center gap-2 text-sm" data-testid="stat-import-row">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: pl(im.platform).color }} />
                <span className="flex-1 min-w-0 truncate">{im.name} <span className="text-slate-500">· {im.rows} {im.kind === 'day' ? 'Tage' : 'Beiträge'} · {new Date(im.at).toLocaleDateString('de-DE')}</span></span>
                <button className="opt !min-h-[38px]" aria-label="Löschen" data-testid="stat-import-del" onClick={() => { if (confirm(`„${im.name}“ und ihre Zahlen löschen?`)) deleteImport(im.id); }}>🗑</button>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function HowTo() {
  return (
    <div className="panel p-4 flex flex-col gap-2 text-sm max-w-3xl" data-testid="stat-howto">
      <b>So kommst du an deine Zahlen</b>
      <p className="text-slate-300">Die Plattformen bieten in ihren Statistik-Bereichen einen Export als CSV- oder Excel-Datei an. Lade ihn herunter (z. B. in „Dateien“ auf dem iPad) und importiere ihn hier:</p>
      <ul className="list-disc pl-5 text-slate-300 flex flex-col gap-1">
        <li><b>TikTok:</b> TikTok Studio → Analysen → Daten herunterladen</li>
        <li><b>Instagram:</b> Meta Business Suite → Insights → Exportieren</li>
        <li><b>YouTube:</b> YouTube Studio → Analytics → Erweiterter Modus → Exportieren (CSV)</li>
      </ul>
      <p className="text-xs text-slate-500">Die Menünamen können sich bei den Plattformen ändern. easyCut erkennt Spalten wie Datum, Aufrufe, Likes, Kommentare, Geteilt, Follower oder Wiedergabezeit automatisch, auf Deutsch und Englisch. Vor dem Import kannst du jede Zuordnung prüfen und ändern.</p>
    </div>
  );
}

function ImportCard({ file, sheets, onDone }: { file: File; sheets: { name: string; rows: string[][] }[]; onDone: () => void }) {
  const [si, setSi] = useState(0);
  const rows = sheets[si].rows;
  const [map, setMap] = useState<Mapping>(() => guessMapping(rows, file.name));
  useEffect(() => { setMap(guessMapping(sheets[si].rows, file.name + ' ' + sheets[si].name)); }, [si]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = rows[map.headerRow] ?? [];
  const res = useMemo(() => buildRows(rows, map), [rows, map]);
  const cols = head.map((h, i) => ({ i, h: h || `Spalte ${i + 1}` }));
  const colSel = (label: string, v: number, set: (n: number) => void, testid: string) => (
    <label className="flex flex-col gap-1 min-w-[150px] flex-1"><span className="label">{label}</span>
      <select className="field" value={v} onChange={(e) => set(+e.target.value)} data-testid={testid}><option value={-1}>–</option>{cols.map((c) => <option key={c.i} value={c.i}>{c.h}</option>)}</select>
    </label>
  );
  return (
    <div className="panel p-3 flex flex-col gap-3 !border-accent/60" data-testid="stat-map">
      <div className="flex items-center gap-2"><b className="flex-1 truncate">Import: {file.name}</b><button className="opt" onClick={onDone} data-testid="stat-map-cancel">Abbrechen</button></div>
      {sheets.length > 1 && <div className="flex gap-1 flex-wrap">{sheets.map((s, i) => <button key={i} className={si === i ? 'opt-on' : 'opt'} onClick={() => setSi(i)} data-testid={`stat-sheet-${i}`}>{s.name}</button>)}</div>}
      <div className="flex gap-3 flex-wrap items-end">
        <div className="flex flex-col gap-1"><span className="label">Plattform</span>
          <div className="flex gap-1 flex-wrap">{PLATFORMS.map((x) => <button key={x.id} className={map.platform === x.id ? 'opt-on' : 'opt'} onClick={() => setMap({ ...map, platform: x.id })} data-testid={`stat-map-pl-${x.id}`}>{x.label}</button>)}</div>
        </div>
        <div className="flex flex-col gap-1"><span className="label">Eine Zeile ist …</span>
          <div className="flex gap-1"><button className={map.kind === 'day' ? 'opt-on' : 'opt'} onClick={() => setMap({ ...map, kind: 'day' })} data-testid="stat-map-kind-day">ein Tag</button><button className={map.kind === 'post' ? 'opt-on' : 'opt'} onClick={() => setMap({ ...map, kind: 'post' })} data-testid="stat-map-kind-post">ein Beitrag</button></div>
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        {colSel('Datum', map.dateCol, (n) => setMap({ ...map, dateCol: n }), 'stat-map-date')}
        {map.kind === 'post' && colSel('Titel', map.titleCol, (n) => setMap({ ...map, titleCol: n }), 'stat-map-title')}
        {map.kind === 'post' && colSel('Link / ID', map.linkCol, (n) => setMap({ ...map, linkCol: n }), 'stat-map-link')}
      </div>
      <div className="flex flex-col gap-1"><span className="label">Kennzahlen</span>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {map.metrics.map((mm, j) => (
            <div key={mm.col} className={`flex items-center gap-2 rounded-lg p-1.5 ${mm.on ? 'bg-ink-900' : 'opacity-60'}`} data-testid="stat-map-metric">
              <input type="checkbox" className="w-6 h-6 accent-accent" checked={mm.on} onChange={(e) => setMap({ ...map, metrics: map.metrics.map((x, k) => (k === j ? { ...x, on: e.target.checked } : x)) })} aria-label={head[mm.col]} />
              <span className="text-xs truncate flex-1" title={head[mm.col]}>{head[mm.col]}</span>
              <select className="field !w-auto !py-1.5 !text-xs" value={METRICS.some((x) => x.key === mm.key) ? mm.key : 'x'} onChange={(e) => setMap({ ...map, metrics: map.metrics.map((x, k) => (k === j ? { ...x, key: e.target.value === 'x' ? 'x:' + head[mm.col].trim() : e.target.value } : x)) })}>
                {METRICS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}<option value="x">eigene: {head[mm.col]}</option>
              </select>
            </div>
          ))}
          {!map.metrics.length && <span className="text-sm text-hot">Keine Spalten mit Zahlen gefunden.</span>}
        </div>
      </div>
      <div className="overflow-x-auto"><table className="text-xs w-full" data-testid="stat-preview">
        <thead><tr>{head.map((h, i) => <th key={i} className="text-left px-2 py-1 text-slate-400 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
        <tbody>{rows.slice(map.headerRow + 1, map.headerRow + 6).map((r, i) => <tr key={i} className="border-t border-ink-700">{head.map((_, j) => <td key={j} className="px-2 py-1 whitespace-nowrap max-w-[220px] truncate">{r[j]}</td>)}</tr>)}</tbody>
      </table></div>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm flex-1" data-testid="stat-map-summary">{res.rows.length} {map.kind === 'day' ? 'Tage' : 'Beiträge'} erkannt{res.skipped.length ? `, ${res.skipped.length} Zeilen übersprungen (${res.skipped.slice(0, 3).map((s) => `Z. ${s.line}: ${s.reason}`).join('; ')}${res.skipped.length > 3 ? ' …' : ''})` : ''}</span>
        <button className="btn-primary !py-3" disabled={!res.rows.length} data-testid="stat-map-go" onClick={async () => {
          await saveImport(file.name + (sheets.length > 1 ? ` · ${sheets[si].name}` : ''), map.platform, map.kind, res.rows);
          toast(`${res.rows.length} ${map.kind === 'day' ? 'Tage' : 'Beiträge'} importiert`, 'ok'); onDone();
        }}>Importieren</button>
      </div>
    </div>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(700);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  return [ref, w] as const;
}
const niceMax = (v: number) => { if (v <= 0) return 1; const e = 10 ** Math.floor(Math.log10(v)); const f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
const short = (v: number) => (v >= 1e6 ? (v / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Mio.' : v >= 1e4 ? Math.round(v / 1e3).toLocaleString('de-DE') + ' Tsd.' : v.toLocaleString('de-DE', { maximumFractionDigits: 1 }));

/** Liniendiagramm: eine Kennzahl, eine Linie pro Plattform, Lücken = keine Daten. Fadenkreuz + Tooltip beim Berühren. */
function LineChart({ rows, metric, p, platforms }: { rows: StatRow[]; metric: string; p: { from: number; to: number }; platforms: Platform[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const data = series(rows, metric, p, platforms);
  const h = 260, padL = 52, padR = 84, padT = 12, padB = 28;
  const n = daysIn(p);
  const max = niceMax(Math.max(0, ...[...data.values()].flatMap((m) => [...m.values()])));
  const x = (t: number) => padL + (n <= 1 ? 0 : ((t - p.from) / DAY / (n - 1)) * (w - padL - padR));
  const y = (v: number) => padT + (1 - v / max) * (h - padT - padB);
  if (!data.size) return <div ref={ref} className="text-sm text-slate-500 py-10 text-center" data-testid="stat-chart-empty">Keine Tageswerte für „{metricLabel(metric)}“ in diesem Zeitraum.</div>;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const xt = Array.from({ length: Math.min(6, n) }, (_, i) => p.from + Math.round((i * (n - 1)) / Math.max(1, Math.min(6, n) - 1)) * DAY);
  const paths = [...data.entries()].map(([id, m]) => {
    let d = '', prev: number | null = null;
    for (const t of [...m.keys()].sort((a, b) => a - b)) { d += `${prev != null && t - prev <= DAY * 1.5 ? 'L' : 'M'}${x(t).toFixed(1)},${y(m.get(t)!).toFixed(1)}`; prev = t; }
    const last = Math.max(...m.keys());
    return { id, d, last, lastV: m.get(last)!, single: m.size === 1 };
  });
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / (w - padL - padR)) * (n - 1));
    setHover(i < 0 || i >= n ? null : p.from + i * DAY);
  };
  const hv = hover != null ? [...data.entries()].filter(([, m]) => m.has(hover)).map(([id, m]) => ({ id, v: m.get(hover)! })) : [];
  return (
    <div ref={ref} className="relative" data-testid="stat-chart">
      <svg width={w} height={h} className="block touch-none select-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`${metricLabel(metric)} pro Tag`}>
        {ticks.map((v) => <g key={v}><line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} stroke="#334155" strokeWidth={1} strokeDasharray={v ? '2 4' : undefined} /><text x={padL - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#94a3b8">{short(v)}</text></g>)}
        {xt.map((t) => <text key={t} x={x(t)} y={h - 8} textAnchor="middle" fontSize={11} fill="#94a3b8">{new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</text>)}
        {paths.map((s) => <g key={s.id}>
          <path d={s.d} fill="none" stroke={pl(s.id).color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" data-testid={`stat-line-${s.id}`} />
          {s.single && <circle cx={x(s.last)} cy={y(s.lastV)} r={4} fill={pl(s.id).color} />}
          {platforms.length <= 4 && <text x={x(s.last) + 6} y={y(s.lastV) + 4} fontSize={11} fill="#e2e8f0">{pl(s.id).label}</text>}
        </g>)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={h - padB} stroke="#94a3b8" strokeWidth={1} />}
        {hv.map((s) => <circle key={s.id} cx={x(hover!)} cy={y(s.v)} r={5} fill={pl(s.id).color} stroke="#0b0b0b" strokeWidth={2} />)}
      </svg>
      {hover != null && hv.length > 0 && (
        <div className="absolute top-1 pointer-events-none bg-ink-950/95 border border-ink-600 rounded-lg px-2.5 py-1.5 text-xs shadow-xl" style={x(hover) > w / 2 ? { right: w - x(hover) + 10 } : { left: x(hover) + 10 }} data-testid="stat-tooltip">
          <div className="text-slate-400 mb-0.5">{new Date(hover).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</div>
          {hv.map((s) => <div key={s.id} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: pl(s.id).color }} />{pl(s.id).label}<b className="ml-auto pl-3 tabular-nums">{fmtMetric(metric, s.v)}</b></div>)}
        </div>
      )}
      {platforms.length > 1 && <div className="flex gap-3 text-xs text-slate-300 mt-1">{paths.map((s) => <span key={s.id} className="flex items-center gap-1"><span className="w-3 h-0.5" style={{ background: pl(s.id).color }} />{pl(s.id).label}</span>)}</div>}
    </div>
  );
}

function DayTable({ rows, metric, p, platforms }: { rows: StatRow[]; metric: string; p: { from: number; to: number }; platforms: Platform[] }) {
  const data = series(rows, metric, p, platforms);
  const days = [...new Set([...data.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => b - a);
  const ids = [...data.keys()];
  return (
    <div className="overflow-auto max-h-[320px]"><table className="text-sm w-full" data-testid="stat-daytable">
      <thead className="sticky top-0 bg-ink-800"><tr><th className="text-left px-2 py-1 label">Datum</th>{ids.map((id) => <th key={id} className="text-right px-2 py-1 label">{pl(id).label}</th>)}</tr></thead>
      <tbody>{days.map((t) => <tr key={t} className="border-t border-ink-700"><td className="px-2 py-1">{new Date(t).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</td>{ids.map((id) => <td key={id} className="px-2 py-1 text-right tabular-nums">{data.get(id)!.has(t) ? fmtMetric(metric, data.get(id)!.get(t)!) : '–'}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

function Posts({ rows, metric, p, platforms }: { rows: StatRow[]; metric: string; p: { from: number; to: number }; platforms: Platform[] }) {
  const all = rows.filter((r) => r.kind === 'post' && platforms.includes(r.platform) && (r.date == null || (r.date >= p.from && r.date <= p.to)));
  const [sort, setSort] = useState(metric);
  const s = all.some((r) => r.metrics[sort] != null) ? sort : metric;
  const list = [...all].filter((r) => r.metrics[s] != null).sort((a, b) => b.metrics[s] - a.metrics[s]).slice(0, 30);
  if (!all.length) return null;
  const cols = METRICS.map((m) => m.key).filter((k) => all.some((r) => r.metrics[k] != null)).slice(0, 6);
  return (
    <div className="panel p-3 flex flex-col gap-2" data-testid="stat-posts">
      <div className="flex items-center gap-2"><b className="flex-1">Beiträge im Zeitraum ({all.length})</b><span className="text-xs text-slate-500">sortiert nach {metricLabel(s)}</span></div>
      <div className="overflow-x-auto"><table className="text-sm w-full">
        <thead><tr><th className="text-left px-2 py-1 label">Beitrag</th><th className="text-left px-2 py-1 label">Datum</th>
          {cols.map((k) => <th key={k} className="text-right px-2 py-1"><button className={`label ${k === s ? '!text-accent' : ''}`} onClick={() => setSort(k)} data-testid={`stat-post-sort-${k}`}>{metricLabel(k)}{k === s ? ' ▼' : ''}</button></th>)}</tr></thead>
        <tbody>{list.map((r) => (
          <tr key={r.id} className="border-t border-ink-700" data-testid="stat-post">
            <td className="px-2 py-1.5 max-w-[320px]"><div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: pl(r.platform).color }} /><span className="truncate">{r.title || r.link || '–'}</span></div></td>
            <td className="px-2 py-1.5 whitespace-nowrap text-slate-400">{r.date != null ? fmtD(r.date) : '–'}</td>
            {cols.map((k) => <td key={k} className="px-2 py-1.5 text-right tabular-nums">{r.metrics[k] != null ? fmtMetric(k, r.metrics[k]) : '–'}</td>)}
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
