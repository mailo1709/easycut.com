import GeneratorSection from './GeneratorSection';
import { useEffect, useState } from 'react';
import Modal from './Modal';
import { CATALOG, GROUPS, estimateBytes, PLAN_50 } from '../downloads/catalog';
import { useDownloads, startDownloads, pauseDownloads, setParallel, loadKeys, saveKeys, pkgCounts, resetFailed, setTargets } from '../downloads/center';
import { getSetting } from '../db/db';
import { useLive } from '../hooks/useLive';
import { db } from '../db/db';
import { storageInfo, fmtBytes, requestPersist, type StorageInfo } from '../storage/persist';
import type { ApiKeys } from '../downloads/sources';
import type { Counts } from '../downloads/queue';
import ModelSection from './ModelSection';
import VoiceModelSection from './VoiceModelSection';
import ClipModelSection from './ClipModelSection';
import LlmModelSection from './LlmModelSection';
import DeviceCheck from './DeviceCheck';

function useConnectionWarning(): string | null {
  const c = (navigator as any).connection;
  const [type, setType] = useState<string | undefined>(c?.type);
  useEffect(() => {
    if (!c) return;
    const f = () => setType(c.type);
    c.addEventListener?.('change', f);
    return () => c.removeEventListener?.('change', f);
  }, [c]);
  if (!navigator.onLine) return 'Keine Internetverbindung.';
  if (type === 'cellular') return 'Du bist im Mobilfunknetz! Große Downloads nur im WLAN starten.';
  if (c?.saveData) return 'Datensparmodus ist aktiv.';
  return null;
}

export default function DownloadCenter({ onClose, autoResume }: { onClose: () => void; autoResume?: string[] }) {
  const st = useDownloads();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [keys, setKeys] = useState<ApiKeys>({});
  const [showKeys, setShowKeys] = useState(false);
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const warn = useConnectionWarning();
  const running = st.state === 'running';

  useEffect(() => {
    loadKeys().then((k) => { setKeys(k); if (!k.pixabay && !k.freesound) setShowKeys(true); });
    getSetting<string[]>('dl.selected', []).then((s) => setSel(new Set(autoResume ?? s)));
    storageInfo().then(setInfo);
    const iv = setInterval(() => storageInfo().then(setInfo), 5000);
    if (autoResume?.length) startDownloads(autoResume);
    return () => clearInterval(iv);
  }, []); // eslint-disable-line

  // Fortschritt pro Paket (reagiert auf Änderungen in der Warteschlange)
  const counts = useLive(async () => {
    const out: Record<string, Counts> = {};
    for (const p of CATALOG) out[p.id] = await pkgCounts(p.id);
    return out;
  }, [], {} as Record<string, Counts>);
  const total = useLive(() => db.dlItems.where('status').equals('done').count(), [], 0);

  const selected = CATALOG.filter((p) => sel.has(p.id));
  const remaining = selected.reduce((n, p) => {
    const c = counts[p.id];
    const t = st.targets[p.id] ?? p.target;
    const left = Math.max(0, t - (c?.done ?? 0));
    return n + (left / t) * estimateBytes(p, t);
  }, 0);
  const loadedBytes = Object.values(counts).reduce((n, c) => n + c.bytes, 0);
  const free = info ? Math.max(0, info.quota - info.usage) : 0;
  const tooBig = info && remaining > free - 1.5 * 1024 ** 3;
  const activeBytes = st.active.reduce((n, a) => n + a.bytes, 0);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleGroup = (g: string) => setSel((s) => {
    const ids = CATALOG.filter((p) => p.group === g).map((p) => p.id);
    const all = ids.every((i) => s.has(i));
    const n = new Set(s);
    ids.forEach((i) => (all ? n.delete(i) : n.add(i)));
    return n;
  });

  return (
    <Modal title="⬇️ Download-Center" onClose={onClose} wide>
      <div className="flex flex-col gap-4" data-testid="download-center">
        <div className={`rounded-xl px-3 py-2 text-sm ${warn ? 'bg-hot/20 text-hot' : 'bg-warn/15 text-warn'}`}>
          📶 {warn ?? 'Nur zu Hause im WLAN verwenden. Die App lädt direkt von Pixabay, Freesound und Openverse – ausschließlich CC0 bzw. Pixabay-Lizenz. Lizenz und Quelle werden pro Datei gespeichert.'}
        </div>

        <div className="panel p-3 flex flex-col gap-2">
          <button className="flex justify-between items-center text-sm font-semibold min-h-[44px]" onClick={() => setShowKeys(!showKeys)}>
            <span>🔑 API-Schlüssel {keys.pixabay && keys.freesound ? '✓' : '(fehlen)'}</span><span>{showKeys ? '▲' : '▼'}</span>
          </button>
          {showKeys && (
            <div className="flex flex-col gap-2">
              <label className="text-xs text-slate-400">Pixabay (Bilder & Videos) – kostenlos auf pixabay.com/api/docs
                <input className="field mt-1" value={keys.pixabay ?? ''} onChange={(e) => setKeys({ ...keys, pixabay: e.target.value.trim() })} placeholder="12345678-abcdef…" autoComplete="off" data-testid="key-pixabay" />
              </label>
              <label className="text-xs text-slate-400">Freesound (Musik & Sounds) – freesound.org/apiv2/apply
                <input className="field mt-1" value={keys.freesound ?? ''} onChange={(e) => setKeys({ ...keys, freesound: e.target.value.trim() })} placeholder="API-Key" autoComplete="off" data-testid="key-freesound" />
              </label>
              <p className="text-[11px] text-slate-500">Openverse braucht keinen Schlüssel. Die Schlüssel bleiben nur auf diesem Gerät.</p>
              <button className="opt-on self-start" onClick={async () => { await saveKeys(keys); setShowKeys(false); }} data-testid="keys-save">Speichern</button>
            </div>
          )}
        </div>

        <GeneratorSection />

        <ModelSection />

        <VoiceModelSection />

        <ClipModelSection />

        <LlmModelSection />

        <DeviceCheck />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <div className="panel p-2"><div className="label">Ausgewählt</div><b>{fmtBytes(remaining)}</b> <span className="text-slate-500 text-xs">noch zu laden</span></div>
          <div className={`panel p-2 ${tooBig ? '!border-hot' : ''}`}><div className="label">Frei</div><b>{fmtBytes(free)}</b>{tooBig && <div className="text-[11px] text-hot">Reicht nicht!</div>}</div>
          <div className="panel p-2"><div className="label">Geladen</div><b>{fmtBytes(loadedBytes + activeBytes)}</b> <span className="text-slate-500 text-xs">{total.toLocaleString('de-DE')} Dateien</span></div>
          <div className="panel p-2"><div className="label">Speicher</div>
            <button className="text-xs underline" onClick={async () => { await requestPersist(); setInfo(await storageInfo()); }}>{info?.persisted ? '🔒 dauerhaft' : '⚠️ nicht dauerhaft – antippen'}</button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="dl-presets">
          <span className="text-xs text-slate-400">Schnellwahl:</span>
          <button className={Object.keys(st.targets).length ? 'opt-on' : 'opt'} disabled={running} data-testid="preset-50" onClick={async () => { await setTargets(PLAN_50); setSel(new Set(Object.keys(PLAN_50))); }}>50-GB-Plan (≈ 48 GB + Selbst erzeugen)</button>
          <button className={!Object.keys(st.targets).length && sel.size === CATALOG.length ? 'opt-on' : 'opt'} disabled={running} data-testid="preset-full" onClick={async () => { await setTargets({}); setSel(new Set(CATALOG.map((p) => p.id))); }}>Alles in voller Menge (≈ {fmtBytes(CATALOG.reduce((n, p) => n + estimateBytes(p), 0))})</button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!running ? (
            <button className="opt-on !px-6" disabled={!sel.size || !navigator.onLine} onClick={() => startDownloads([...sel])} data-testid="dl-start">
              {st.state === 'paused' ? '▶ Fortsetzen' : '▶ Starten'}
            </button>
          ) : (
            <button className="opt !px-6" onClick={pauseDownloads} data-testid="dl-pause">⏸ Pause</button>
          )}
          <span className="text-xs text-slate-400 ml-2">Parallel</span>
          {[1, 2, 3, 4, 6].map((n) => <button key={n} className={st.parallel === n ? 'opt-on' : 'opt'} onClick={() => setParallel(n)}>{n}</button>)}
          <span className="text-xs text-slate-400 ml-2">Videos</span>
          {(['large', 'medium'] as const).map((q) => <button key={q} className={st.quality === q ? 'opt-on' : 'opt'} disabled={running} onClick={() => useDownloads.setState({ quality: q })}>{q === 'large' ? '1080p' : '720p'}</button>)}
        </div>
        {st.message && <div className="text-sm text-warn">{st.message}</div>}

        {st.active.length > 0 && (
          <div className="flex flex-col gap-1">
            {st.active.map((a) => (
              <div key={a.key} className="text-xs text-slate-400 flex justify-between"><span className="truncate">⬇️ {a.key}</span><span>{fmtBytes(a.bytes)}</span></div>
            ))}
          </div>
        )}

        {GROUPS.map((g) => {
          const pk = CATALOG.filter((p) => p.group === g);
          const est = pk.reduce((n, p) => n + estimateBytes(p), 0);
          return (
            <div key={g} className="flex flex-col gap-1.5">
              <button className="flex justify-between items-center min-h-[44px]" onClick={() => toggleGroup(g)}>
                <span className="font-bold">{g}</span>
                <span className="text-xs text-slate-400">ca. {fmtBytes(est)} · alle {pk.every((p) => sel.has(p.id)) ? 'abwählen' : 'wählen'}</span>
              </button>
              {pk.map((p) => {
                const c = counts[p.id];
                const tg = st.targets[p.id] ?? p.target;
                const pct = c ? Math.min(100, (c.done / tg) * 100) : 0;
                return (
                  <label key={p.id} className={`panel px-3 py-2 flex items-center gap-3 min-h-[56px] ${sel.has(p.id) ? '!border-accent' : ''}`} data-testid={`pkg-${p.id}`}>
                    <input type="checkbox" className="w-5 h-5 accent-[rgb(var(--accent))]" checked={sel.has(p.id)} onChange={() => toggle(p.id)} disabled={running} />
                    <span className="text-xl">{p.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium flex justify-between gap-2">
                        <span className="truncate">{p.label}</span>
                        <span className="text-xs text-slate-400 shrink-0">{(c?.done ?? 0).toLocaleString('de-DE')} / {tg.toLocaleString('de-DE')} · {fmtBytes(c?.bytes ?? 0)} / ~{fmtBytes(estimateBytes(p, tg))}</span>
                      </div>
                      <div className="h-1.5 bg-ink-600 rounded mt-1 overflow-hidden"><div className="h-full bg-accent" style={{ width: pct + '%' }} /></div>
                      {!!c?.failed && <button className="text-[11px] text-warn underline" onClick={(e) => { e.preventDefault(); resetFailed(p.id); }}>{c.failed} fehlgeschlagen – erneut versuchen</button>}
                    </div>
                  </label>
                );
              })}
            </div>
          );
        })}

        {st.log.length > 0 && (
          <details className="text-xs text-slate-400">
            <summary className="min-h-[44px] flex items-center">Protokoll ({st.log.length})</summary>
            {st.log.map((l, i) => <div key={i}>{l}</div>)}
          </details>
        )}
        <p className="text-[11px] text-slate-500">
          Tipp: App während der Downloads geöffnet lassen und das iPhone ans Ladegerät hängen. Wird die App geschlossen, geht es beim nächsten Öffnen dort weiter, wo es aufgehört hat.
          Pixabay liefert pro Suche max. 500 Treffer; Freesound erlaubt 2.000 Anfragen pro Tag – große Pakete brauchen evtl. mehrere Tage.
          Bitte beachte die Nutzungsbedingungen der Anbieter (z. B. untersagt Pixabay systematische Massen-Downloads).
        </p>
      </div>
    </Modal>
  );
}

