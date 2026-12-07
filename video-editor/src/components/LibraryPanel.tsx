import { useRef, useState } from 'react';
import { db } from '../db/db';
import { useLive } from '../hooks/useLive';
import { parseTextFile, textToFile } from '../engine/textTemplates';
import { saveTextStyle } from '../library/userLib';
import { shareOrDownload } from '../ui/share';
import type { TextStyle } from '../types';
import type { AssetCategory } from '../types';
import { addText, setTransition } from '../store/actions';
import { useUI, toast } from '../store/uiStore';
import { useProject } from '../store/projectStore';
import { stopPreview } from '../library/audition';
import AssetBrowser from './library/AssetBrowser';
import { TRANSITIONS } from '../engine/effects';
import TransitionGrid from './transitions/TransitionGrid';
import { TEXT_PRESETS } from '../engine/text';
import LibraryManager from './LibraryManager';

const TABS: { id: string; label: string; icon: string }[] = [
  { id: 'user', label: 'Meine', icon: '📱' },
  { id: 'music', label: 'Musik', icon: '🎵' },
  { id: 'sfx', label: 'Sounds', icon: '💥' },
  { id: 'video', label: 'Videos', icon: '🎞️' },
  { id: 'image', label: 'Bilder', icon: '🖼️' },
  { id: 'overlay', label: 'Overlays', icon: '✨' },
  { id: 'text', label: 'Text', icon: 'T' },
  { id: 'transitions', label: 'Übergänge', icon: '⧉' },
  { id: 'voice', label: 'Aufnahmen', icon: '🎙️' },
];

export { stopPreview };

export default function LibraryPanel({ tabs = TABS.map((t) => t.id) }: { tabs?: string[] }) {
  const stored = useUI((s) => s.libraryTab);
  const setTab = useUI((s) => s.setLibraryTab);
  const tab = tabs.includes(stored) ? stored : tabs[0];
  const [manage, setManage] = useState(false);
  const shown = TABS.filter((t) => tabs.includes(t.id));
  return (
    <div className="flex flex-col h-full min-h-0">
      {shown.length > 1 && (
        <div className="flex gap-1.5 px-2 pb-2 shrink-0 overflow-x-auto scroll-thin">
          {shown.map((t) => (
            <button key={t.id} className={tab === t.id ? 'opt-on' : 'opt'} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
              <span>{t.icon}</span>{t.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex-1 min-h-0">
        {tab === 'text' ? <TextTab /> : tab === 'transitions' ? <TransitionsTab /> : <AssetBrowser key={tab} category={tab as AssetCategory} onManage={() => setManage(true)} />}
      </div>
      {manage && <LibraryManager onClose={() => setManage(false)} />}
    </div>
  );
}

function PresetCard({ label, style, sub, testid }: { label: string; style: Partial<TextStyle> & { kind: 'title' | 'subtitle' }; sub: string; testid: string }) {
  return (
    <button className="panel p-3 text-left hover:border-accent" onClick={() => addText(style)} data-testid={testid}>
      <div style={{ fontFamily: `"${style.font ?? (style.kind === 'title' ? 'Anton' : 'Montserrat')}"`, color: style.gradient?.on ? style.gradient.from : style.color ?? '#fff', fontSize: 18, textTransform: (style.uppercase ?? style.kind === 'title') ? 'uppercase' : 'none', letterSpacing: style.letterSpacing ? Math.min(4, style.letterSpacing / 3) : undefined }}>
        {label}
      </div>
      <div className="text-[10px] text-slate-500 mt-1">{sub}</div>
    </button>
  );
}

const kindLabel = (k: string) => (k === 'title' ? 'Titel' : 'Untertitel');

export function TextTab() {
  const mine = useLive(() => db.userItems.where('kind').equals('textstyle').toArray(), [], []);
  const fileRef = useRef<HTMLInputElement>(null);
  const basic = TEXT_PRESETS.filter((p) => !p.group);
  const grafik = TEXT_PRESETS.filter((p) => p.group === 'grafik');
  return (
    <div className="p-2 flex flex-col gap-3 overflow-y-auto h-full">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 content-start">
        {basic.map((p) => <PresetCard key={p.label} label={p.label} style={p.style} sub={kindLabel(p.style.kind)} testid="add-text" />)}
      </div>
      <div className="label">Bauchbinden, Callouts & Pfeile</div>
      <p className="text-[11px] text-slate-500 -mt-2">Alles bleibt bearbeitbar: Text, Farben, Grafik und Animation im Text-Bereich ändern.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 content-start" data-testid="text-grafik">
        {grafik.map((p) => <PresetCard key={p.label} label={p.label} style={p.style} sub="Grafik-Vorlage" testid="add-text-grafik" />)}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="label">⭐ Meine Textvorlagen</div>
        <button className="opt !min-h-[34px] !text-xs" onClick={() => fileRef.current?.click()} data-testid="text-import">⤒ Vorlage importieren</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden data-testid="text-import-input" onChange={async (e) => {
          const files = Array.from(e.target.files ?? []); e.target.value = '';
          for (const f of files) {
            try { const r = parseTextFile(await f.text()); await saveTextStyle(r.name, r.style); }
            catch (err) { toast(`${f.name}: ${(err as Error).message}`, 'error'); }
          }
        }} />
      </div>
      {mine.length === 0 ? (
        <p className="text-xs text-slate-500" data-testid="text-mine-empty">Noch keine eigenen Vorlagen. Im Text-Bereich unter „✨ Feinschliff“ auf „⭐ Als Vorlage“ tippen oder eine .easycut-text.json-Datei importieren.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 content-start">
          {mine.map((m) => (
            <div key={m.id} className="flex flex-col gap-1">
              <PresetCard label={m.name} style={{ kind: 'title', ...m.data }} sub={kindLabel(m.data?.kind ?? 'title')} testid="text-mine" />
              <div className="flex gap-1">
                <button className="opt flex-1 !min-h-[30px] !text-[11px]" data-testid="text-mine-export" onClick={() => shareOrDownload(new File([textToFile(m.name, m.data)], `${m.name.replace(/[^\wäöüÄÖÜß -]/g, '').trim() || 'Text'}.easycut-text.json`, { type: 'application/json' }))}>⤓ Datei</button>
                <button className="opt !min-h-[30px] !text-[11px]" data-testid="text-mine-del" title="Löschen" onClick={() => db.userItems.delete(m.id)}>🗑</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TransitionsTab() {
  const project = useProject((s) => s.project);
  const selectedId = useProject((s) => s.selectedId);
  const time = useProject((s) => s.time);
  const vids = (project?.data.clips ?? []).filter((c) => c.track === 'video');
  // Ziel: ausgewählter Video-Clip, sonst der Clip unter dem Abspielkopf
  const target = vids.find((c) => c.id === selectedId) ?? vids.find((c) => time >= c.start && time < c.start + c.duration);
  const idx = target ? vids.indexOf(target) : -1;
  const usable = target && idx > 0;
  return (
    <div className="p-2 flex flex-col gap-2 h-full overflow-y-auto">
      <p className="text-xs text-slate-400">
        {usable ? <>Übergang <b>vor</b> Clip {idx + 1} auf der Video-Spur:</> : 'Wähle auf der Video-Spur einen Clip ab dem 2. Clip aus. Der Übergang wird zwischen ihm und dem vorherigen Clip eingefügt.'}
      </p>
      <TransitionGrid value={target?.transitionIn?.type} disabled={!usable}
        onPick={(t) => target && setTransition(target.id, t ? { type: t, duration: target.transitionIn?.duration ?? 0.6 } : undefined)} />
      <button className="btn mt-2" disabled={vids.length < 2} onClick={() => {
        const st = useProject.getState();
        st.commit((d) => { d.clips.filter((c) => c.track === 'video').sort((a, b) => a.start - b.start).slice(1).forEach((c, i) => { void i; c.transitionIn = { type: TRANSITIONS[Math.floor(Math.random() * TRANSITIONS.length)].type, duration: 0.6 }; }); });
        toast('Zufällige Übergänge auf alle Schnitte gesetzt', 'ok');
      }}>🎲 Allen Schnitten Übergänge geben</button>
    </div>
  );
}
