import { deadlines } from '../../workspace/workspaceCore';
// Startseite: alle Bereiche, Projektverwaltung, Absturz-Wiederherstellung
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../ui/icons';
import { db } from '../../db/db';
import { useLive } from '../../hooks/useLive';
import { lastOpenProject, markOpen, useProject } from '../../store/projectStore';
import { importProjectPackage } from '../../library/projectPackage';
import { useUI, toast } from '../../store/uiStore';
import { APP_VERSION, onSwState, applyUpdate, STARTED_AT } from '../../pwa';
import StorageBadge from '../StorageBadge';
import LibraryManager from '../LibraryManager';
import LibraryPanel from '../LibraryPanel';
import TemplatePicker from '../TemplatePicker';
import Modal from '../Modal';
import ProjectCard from './ProjectCard';
import NewProjectSheet from './NewProjectSheet';
import EffectsGallery from './EffectsGallery';
import FontsModal from './FontsModal';
import AiToolsModal from './AiToolsModal';
import SettingsModal from './SettingsModal';
import { usePlanner } from '../../planner/planner';

type Sheet = null | 'new' | 'templates' | 'library' | 'sounds' | 'effects' | 'fonts' | 'ai' | 'settings';

export default function Home() {
  const projects = useLive(() => db.projects.orderBy('updatedAt').reverse().toArray(), [], []);
  const counts = useLive(async () => ({ assets: await db.assets.count(), planned: await db.posts.where('status').equals('planned').count(), due: deadlines(await db.work.toArray()).filter((d) => d.days <= 3).length }), [], { assets: 0, planned: 0, due: 0 });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  // Neue Version direkt nach dem Öffnen (Startseite, noch nichts begonnen) → automatisch aktivieren,
  // statt auf einen Knopf zu warten, den man leicht übersieht
  useEffect(() => {
    const off = onSwState((s) => { if (s.needRefresh && Date.now() - STARTED_AT < 20000) { toast('Neue Version wird aktiviert …', 'info'); applyUpdate(); } });
    return () => { off(); };
  }, []);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'updated' | 'name' | 'created'>('updated');
  const [crashId, setCrashId] = useState(() => lastOpenProject());
  const importRef = useRef<HTMLInputElement>(null);
  const crashed = crashId ? projects.find((p) => p.id === crashId) : undefined;

  const active = projects.filter((p) => !p.archived);
  const list = useMemo(() => {
    const words = q.toLowerCase().trim();
    const l = projects.filter((p) => (tab === 'archive' ? p.archived : !p.archived) && (!words || p.name.toLowerCase().includes(words)));
    if (sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    if (sort === 'created') l.sort((a, b) => b.createdAt - a.createdAt);
    return l;
  }, [projects, tab, q, sort]);

  const tiles: { id: Sheet | 'downloads' | 'import' | 'planner' | 'camera' | 'workspace'; icon: string; label: string; sub?: string; testid?: string }[] = [
    { id: 'templates', icon: '📝', label: 'Vorlagen', testid: 'from-template' },
    { id: 'library', icon: '🗂', label: 'Data Center', sub: counts.assets.toLocaleString('de-DE'), testid: 'manage-library' },
    { id: 'sounds', icon: '🎵', label: 'Sounds & Musik', testid: 'home-sounds' },
    { id: 'effects', icon: '✦', label: 'Effekte', testid: 'home-effects' },
    { id: 'fonts', icon: 'T', label: 'Text & Schriften', testid: 'home-fonts' },
    { id: 'ai', icon: '✨', label: 'KI-Werkzeuge', testid: 'home-ai' },
    { id: 'camera', icon: '📷', label: 'iPhone-Kamera', testid: 'home-camera' },
    { id: 'workspace', icon: '🗂️', label: 'Workspace', sub: counts.due ? `${counts.due} Fristen` : undefined, testid: 'home-workspace' },
    { id: 'planner', icon: '📅', label: 'Posting-Planer', sub: counts.planned ? `${counts.planned} geplant` : undefined, testid: 'home-planner' },
    { id: 'downloads', icon: '⬇️', label: 'Download-Center', testid: 'open-downloads-home' },
    { id: 'import', icon: '📥', label: 'Projekt importieren', testid: 'home-import' },
    { id: 'settings', icon: '⚙️', label: 'Einstellungen', testid: 'home-settings' },
  ];

  return (
    <div className="flex-1 overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-5">
        <header className="flex items-center gap-3 justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-accent text-accent-fg grid place-items-center text-2xl font-black text-ink-950">S</div>
            <div><h1 className="text-2xl font-extrabold tracking-tight leading-none">easyCut</h1><p className="text-slate-400 text-xs" data-testid="version">v{APP_VERSION} · offline</p></div>
          </div>
          <StorageBadge compact />
        </header>

        {crashed && (
          <div className="panel p-3 flex items-center gap-3 !border-warn/60 bg-warn/10" data-testid="crash-banner">
            <div className="flex-1 text-sm">Weiter, wo du aufgehört hast: <b>„{crashed.name}“</b> (alles ist gespeichert).</div>
            <button className="btn-primary" onClick={() => useProject.getState().open(crashed)}>Weiter bearbeiten</button>
            <button className="opt" onClick={() => { markOpen(null); setCrashId(null); }}>✕</button>
          </div>
        )}

        <button className="btn-primary !py-4 !text-lg rounded-2xl" onClick={() => setSheet('new')} data-testid="new-project">＋ Neues Projekt</button>

        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {tiles.map((t) => (
            <button key={t.label} className="panel p-2 py-3 flex flex-col items-center gap-1 hover:bg-ink-700 active:scale-95 transition" data-testid={t.testid}
              onClick={() => t.id === 'camera' ? useUI.getState().setModal('camera') : t.id === 'workspace' ? useUI.getState().setModal('workspace') : t.id === 'planner' ? usePlanner.getState().show() : t.id === 'downloads' ? useUI.getState().setModal('downloads') : t.id === 'import' ? importRef.current?.click() : setSheet(t.id)}>
              <span className="h-7 grid place-items-center text-slate-200"><Icon id={'home-' + t.id} size={26} fallback={t.icon} /></span>
              <span className="text-[11px] text-center leading-tight">{t.label}</span>
              {t.sub && <span className="text-[10px] text-slate-500">{t.sub}</span>}
            </button>
          ))}
        </div>
        <input ref={importRef} type="file" accept=".seacut,.zip,application/zip" hidden data-testid="import-input" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try { const p = await importProjectPackage(f, (s) => toast(s)); toast(`„${p.name}“ importiert`, 'ok'); } catch (err: any) { toast('Import: ' + err.message, 'error'); }
        }} />

        {active.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="font-bold">Letzte Projekte</h2>
            <div className="flex gap-2 overflow-x-auto scroll-thin pb-1" data-testid="recent">
              {active.slice(0, 8).map((p) => <ProjectCard key={p.id} p={p} small />)}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold mr-auto">Alle Projekte</h2>
            <button className={tab === 'active' ? 'opt-on' : 'opt'} onClick={() => setTab('active')}>Aktiv ({active.length})</button>
            <button className={tab === 'archive' ? 'opt-on' : 'opt'} onClick={() => setTab('archive')} data-testid="tab-archive">Archiv ({projects.length - active.length})</button>
          </div>
          <div className="flex gap-2">
            <input className="field flex-1" placeholder="Projekte suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="field !w-auto" value={sort} onChange={(e) => setSort(e.target.value as any)}>
              <option value="updated">Zuletzt bearbeitet</option><option value="created">Neueste zuerst</option><option value="name">Name A–Z</option>
            </select>
          </div>
          {list.length === 0 ? (
            <div className="panel p-8 text-center text-slate-400 text-sm">
              {tab === 'archive' ? 'Das Archiv ist leer.' : <>Noch keine Projekte. Tippe oben auf <b className="text-white">„Neues Projekt“</b>.</>}
            </div>
          ) : (
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="all-projects">
              {list.map((p) => <ProjectCard key={p.id} p={p} />)}
            </div>
          )}
        </section>
        <footer className="text-center text-[11px] text-slate-500 pt-2">Ohne Konto · ohne Werbung · ohne Tracking · funktioniert ohne Internet</footer>
      </div>

      {sheet === 'new' && <NewProjectSheet onClose={() => setSheet(null)} />}
      {sheet === 'templates' && <Modal title="📝 Vorlagen" onClose={() => setSheet(null)}><TemplatePicker mode="new" onDone={() => setSheet(null)} /></Modal>}
      {sheet === 'library' && <LibraryManager onClose={() => setSheet(null)} />}
      {sheet === 'sounds' && <Modal title="🎵 Sounds & Musik" onClose={() => setSheet(null)} wide><div className="h-[65vh]"><LibraryPanel tabs={['music', 'sfx', 'voice']} /></div></Modal>}
      {sheet === 'effects' && <EffectsGallery onClose={() => setSheet(null)} />}
      {sheet === 'fonts' && <FontsModal onClose={() => setSheet(null)} />}
      {sheet === 'ai' && <AiToolsModal onClose={() => setSheet(null)} />}
      {sheet === 'settings' && <SettingsModal onClose={() => setSheet(null)} onLibrary={() => setSheet('library')} />}
    </div>
  );
}
