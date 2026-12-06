// Mischpult: ein Kanalzug je Tonspur (Lautstärke, Balance, Stumm, Solo, Pegel) + Master mit Limiter und Lautheit
import { useEffect, useRef, useState } from 'react';
import { useProject } from '../../store/projectStore';
import { useUI, toast } from '../../store/uiStore';
import { audioMeters, togglePlay } from '../../engine/player';
import { mixChannels, setChannel, setMaster, resetMixer, normalizeLoudness } from '../../audio/mixActions';
import CompSection from './CompSection';
import { posToDb, dbToPos, dbToGain, gainToDb, fmtDb, levels, meterPos, LOUDNESS_TARGETS } from '../../audio/mixMath';

/** Senkrechter Fader: ziehen, Doppeltippen = 0 dB */
function Fader({ value, onChange, testid, color }: { value: number; onChange: (gain: number, live: boolean) => void; testid: string; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; pos: number } | null>(null);
  const last = useRef(0);
  const pos = dbToPos(gainToDb(value));
  const down = (e: React.PointerEvent) => {
    const now = Date.now();
    if (now - last.current < 300) { onChange(1, false); last.current = 0; return; }
    last.current = now;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    useProject.getState().beginGesture();
    const r = ref.current!.getBoundingClientRect();
    // Tippen neben den Griff springt dorthin, Ziehen am Griff bewegt relativ
    const at = 1 - (e.clientY - r.top) / r.height;
    const startPos = Math.abs(at - pos) < 0.08 ? pos : Math.max(0, Math.min(1, at));
    drag.current = { y: e.clientY, pos: startPos };
    if (startPos !== pos) onChange(dbToGain(posToDb(startPos)), true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = ref.current!.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, d.pos - (e.clientY - d.y) / r.height));
    let db = posToDb(p);
    if (Math.abs(db) < 0.4) db = 0; // bei 0 dB einrasten
    onChange(dbToGain(db), true);
  };
  const up = () => { if (drag.current) { drag.current = null; useProject.getState().undoIfUnchanged(); } };
  return (
    <div ref={ref} className="relative w-9 h-full touch-none select-none cursor-ns-resize" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      data-testid={testid} role="slider" aria-valuenow={Math.round(gainToDb(value) * 10) / 10} aria-label="Lautstärke">
      <div className="absolute left-1/2 -ml-[2px] top-0 bottom-0 w-1 rounded bg-ink-950" />
      {[6, 0, -6, -12, -24, -40].map((db) => (
        <div key={db} className="absolute left-0 right-0 flex items-center pointer-events-none" style={{ bottom: `${dbToPos(db) * 100}%` }}>
          <div className={`h-px ${db === 0 ? 'w-full bg-slate-400' : 'w-2 bg-slate-600'}`} />
        </div>
      ))}
      <div className="absolute left-0 right-0 h-5 -mb-2.5 rounded-md shadow-lg pointer-events-none border border-black/40"
        style={{ bottom: `${pos * 100}%`, background: `linear-gradient(${color}, #334155)` }}>
        <div className="mx-1 mt-[9px] h-px bg-black/60" />
      </div>
    </div>
  );
}

/** Pegelbalken (wird direkt per Referenz aktualisiert, ohne React-Neuzeichnen) */
function MeterBar({ id }: { id: string }) {
  return (
    <div className="relative w-2.5 h-full rounded-sm bg-ink-950 overflow-hidden" data-meter={id}>
      <div className="absolute inset-x-0 bottom-0 meter-fill" style={{ height: '0%', background: 'linear-gradient(to top, #22c55e 0%, #22c55e 70%, #eab308 85%, #ef4444 97%)', backgroundSize: '100% var(--mh, 100px)', backgroundPosition: 'bottom' }} />
      <div className="absolute inset-x-0 h-0.5 bg-white/80 meter-hold" style={{ bottom: '0%' }} />
    </div>
  );
}

function Strip({ id, label, color, gain, onGain, children, testid }: { id: string; label: string; color: string; gain: number; onGain: (g: number, live: boolean) => void; children?: React.ReactNode; testid: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 w-[86px] shrink-0 rounded-xl bg-ink-700/60 p-1.5" data-testid={`strip-${testid}`}>
      <div className="text-[11px] font-semibold truncate w-full text-center" style={{ color }} title={label}>{label}</div>
      <div className="flex gap-1.5 h-[150px] items-stretch">
        <MeterBar id={id} />
        <Fader value={gain} onChange={onGain} testid={`mix-fader-${testid}`} color={color} />
      </div>
      <div className="text-[11px] tabular-nums text-slate-300" data-testid={`mix-db-${testid}`}>{fmtDb(gainToDb(gain))} dB</div>
      {children}
    </div>
  );
}

export default function Mixer() {
  const d = useProject((s) => s.project?.data);
  const playing = useProject((s) => s.playing);
  const [target, setTarget] = useState(LOUDNESS_TARGETS[0].id);
  const [busy, setBusy] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // Pegel ~30× pro Sekunde aus den Analysern lesen
  useEffect(() => {
    let raf = 0;
    const buf = new Float32Array(2048);
    const hold = new Map<string, { v: number; t: number }>();
    const set = (id: string, db: number) => {
      const el = root.current?.querySelector<HTMLElement>(`[data-meter="${CSS.escape(id)}"]`);
      if (!el) return;
      const p = meterPos(db);
      const fill = el.querySelector<HTMLElement>('.meter-fill')!, h = el.querySelector<HTMLElement>('.meter-hold')!;
      fill.style.height = `${p * 100}%`;
      fill.style.setProperty('--mh', `${el.clientHeight}px`);
      const now = performance.now(), ph = hold.get(id);
      if (!ph || p >= ph.v || now - ph.t > 1200) hold.set(id, { v: p, t: now });
      h.style.bottom = `${(hold.get(id)!.v) * 100}%`;
      el.dataset.level = db.toFixed(1);
    };
    const loop = () => {
      const m = audioMeters();
      const ids = [...(root.current?.querySelectorAll<HTMLElement>('[data-meter]') ?? [])].map((e) => e.dataset.meter!);
      for (const id of ids) {
        const a = id === 'master' ? m?.master : m?.buses.get(id);
        if (!a) { set(id, -Infinity); continue; }
        const x = buf.subarray(0, a.fftSize);
        a.getFloatTimeDomainData(x);
        set(id, levels(x).peak);
      }
      const red = root.current?.querySelector<HTMLElement>('[data-testid=mix-limiter]');
      if (red) { const on = !!m && m.limiter.reduction < -1; red.style.opacity = on ? '1' : '0.25'; red.dataset.on = on ? '1' : '0'; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!d) return null;
  const ch = mixChannels(d);
  const solo = ch.some((c) => c.state.solo);
  const norm = async () => {
    const t = LOUDNESS_TARGETS.find((x) => x.id === target)!;
    setBusy('Lautheit wird gemessen …');
    try {
      const r = await normalizeLoudness(t.lufs, (i) => setBusy(`Wird angeglichen … (Durchgang ${i})`));
      toast(`Lautheit: ${r.before.toFixed(1)} → ${r.after.toFixed(1)} LUFS (${t.label})`, 'ok');
    } catch (e: any) { toast(String(e?.message || e), 'error'); }
    setBusy(null);
  };
  return (
    <div ref={root} className="flex flex-col gap-3 p-3 h-full overflow-y-auto scroll-thin" data-testid="mixer">
      <div className="flex gap-1.5 flex-wrap items-center shrink-0">
        <button className="opt !min-h-[36px] !text-xs" onClick={() => togglePlay()} data-testid="mix-play">{playing ? '⏸ Pause' : '▶ Abspielen'}</button>
        <button className="opt !min-h-[36px] !text-xs" onClick={resetMixer} data-testid="mix-reset">⟲ Alles auf 0 dB</button>
        {solo && <span className="text-[11px] text-warn">Solo aktiv – nur gelbe Spuren klingen</span>}
      </div>
      {!ch.length && <p className="text-sm text-slate-400 shrink-0">Noch kein Ton im Projekt. Füge Musik, Sounds, ein Voiceover oder ein Video mit Ton hinzu.</p>}
      <div className="flex gap-2 overflow-x-auto scroll-thin pb-2 shrink-0">
        {ch.map((c) => (
          <Strip key={c.key} id={c.key} label={c.label} color={c.color} gain={c.state.gain ?? 1} testid={c.key} onGain={(g, l) => setChannel(c.key, { gain: g }, l)}>
            <input type="range" min={-1} max={1} step={0.05} value={c.state.pan ?? 0} className="w-full" aria-label="Balance" data-testid={`mix-pan-${c.key}`}
              onPointerDown={() => useProject.getState().beginGesture()} onPointerUp={() => useProject.getState().undoIfUnchanged()}
              onChange={(e) => setChannel(c.key, { pan: Math.abs(+e.target.value) < 0.06 ? 0 : +e.target.value }, true)} onDoubleClick={() => setChannel(c.key, { pan: 0 })} />
            <div className="text-[10px] text-slate-400 -mt-1">{!c.state.pan ? 'Mitte' : c.state.pan < 0 ? `L ${Math.round(-c.state.pan * 100)}` : `R ${Math.round(c.state.pan * 100)}`}</div>
            <div className="flex gap-1">
              <button className={`w-8 h-8 rounded-md text-xs font-bold ${c.state.muted ? 'bg-hot text-white' : 'bg-ink-600'}`} onClick={() => setChannel(c.key, { muted: !c.state.muted })} data-testid={`mix-mute-${c.key}`} title="Stumm">M</button>
              <button className={`w-8 h-8 rounded-md text-xs font-bold ${c.state.solo ? 'bg-warn text-ink-950' : 'bg-ink-600'}`} onClick={() => setChannel(c.key, { solo: !c.state.solo })} data-testid={`mix-solo-${c.key}`} title="Solo">S</button>
            </div>
          </Strip>
        ))}
        <Strip id="master" label="Gesamt" color="#f8fafc" gain={d.masterVolume} testid="master" onGain={(g, l) => setMaster(Math.min(4, g), l)}>
          <div className="text-[10px] font-bold px-1.5 rounded bg-hot text-white" style={{ opacity: 0.25 }} data-testid="mix-limiter" title="Leuchtet, wenn der Begrenzer Übersteuern verhindert">LIMIT</div>
        </Strip>
      </div>

      <CompSection d={d} />

      <div className="rounded-xl bg-ink-700/60 p-3 flex flex-col gap-2 shrink-0">
        <div className="label">🎯 Lautheit für</div>
        <div className="flex gap-1.5 flex-wrap">
          {LOUDNESS_TARGETS.map((t) => <button key={t.id} className={target === t.id ? 'opt-on !min-h-[36px] !text-xs' : 'opt !min-h-[36px] !text-xs'} onClick={() => setTarget(t.id)} data-testid={`lufs-${t.id}`}>{t.label} ({t.lufs})</button>)}
        </div>
        <button className="btn-primary !py-2.5" disabled={!!busy || !ch.length} onClick={norm} data-testid="mix-normalize">{busy ?? 'Lautstärke automatisch angleichen'}</button>
        <div className="text-[11px] text-slate-400" data-testid="mix-lufs">
          {d.loudness ? <>Zuletzt: <b className="text-slate-200">{d.loudness.measured.toFixed(1)} LUFS</b> (Ziel {d.loudness.target}) · Gesamt {fmtDb(gainToDb(d.masterVolume))} dB. Nach größeren Änderungen nochmal tippen.</> : 'Misst die Lautheit des ganzen Videos (wie beim Export) und stellt den Gesamt-Regler passend ein.'}
        </div>
      </div>

      <div className="rounded-xl bg-ink-700/60 p-3 flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between">
          <div className="label">🎙 Musik leiser, wenn gesprochen wird</div>
          <button className={d.ducking.enabled ? 'opt-on !min-h-[32px] !text-xs' : 'opt !min-h-[32px] !text-xs'} data-testid="mix-duck"
            onClick={() => useProject.getState().commit((x) => { x.ducking.enabled = !x.ducking.enabled; })}>{d.ducking.enabled ? 'An' : 'Aus'}</button>
        </div>
        {d.ducking.enabled && (
          <label className="flex items-center gap-3 text-xs">
            <span className="w-24 shrink-0 text-slate-400">Musik auf</span>
            <input type="range" min={0} max={1} step={0.01} value={d.ducking.level} data-testid="mix-duck-level"
              onPointerDown={() => useProject.getState().beginGesture()} onPointerUp={() => useProject.getState().undoIfUnchanged()}
              onChange={(e) => useProject.getState().live((x) => { x.ducking.level = +e.target.value; })} />
            <span className="tabular-nums w-14 text-right">{fmtDb(gainToDb(d.ducking.level))} dB</span>
          </label>
        )}
        <p className="text-[11px] text-slate-500">Gilt für Voiceover-Aufnahmen. Feinere Zeiten unter Projekt-Einstellungen.</p>
      </div>
      <p className="text-[11px] text-slate-500 shrink-0">Fader ziehen = lauter/leiser (doppelt tippen = 0 dB). M = stumm, S = nur diese Spur hören. Die Balken zeigen beim Abspielen den Pegel; rot heißt fast zu laut.</p>
    </div>
  );
}

export const openMixer = () => useUI.getState().setPanel('mixer');
