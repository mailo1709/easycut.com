import { useProject } from './store/projectStore';
import { lazy, Suspense } from 'react';
const WorkspaceModal = lazy(() => import('./components/workspace/WorkspaceModal'));
import { useUI } from './store/uiStore';
import Home from './components/home/Home';
import Editor from './components/Editor';
import UpdateBanner from './components/UpdateBanner';
import DownloadCenter from './components/DownloadCenter';
import AudioTrimmer from './components/library/AudioTrimmer';
import DragLayer from './components/DragLayer';
import PlannerModal from './components/planner/PlannerModal';
import { ItemSheet } from './components/library/ManageTools';
import { startReminders } from './planner/planner';
import { useEffect, useState } from 'react';
import { interruptedDownloads } from './downloads/center';
import CameraStudio from './components/camera/CameraStudio';
import PlanBar from './components/ai/PlanBar';
import TextQuickEdit from './components/text/TextQuickEdit';
import { storageInfo, fmtBytes } from './storage/persist';
import { toast } from './store/uiStore';

export default function App() {
  const project = useProject((s) => s.project);
  const toasts = useUI((s) => s.toasts);
  const modal = useUI((s) => s.modal);
  const [resume, setResume] = useState<string[] | null>(null);
  const [resumeNow, setResumeNow] = useState<string[] | undefined>();
  useEffect(() => { startReminders(); }, []);
  // Reise-Modus: rechtzeitig warnen, bevor der Speicher voll ist (Aufnahmen/Export würden sonst scheitern)
  useEffect(() => {
    let warned = 0;
    const check = async () => {
      const s = await storageInfo();
      if (!s.quota) return;
      const free = s.quota - s.usage;
      const level = free < 512 * 2 ** 20 ? 2 : free < 2 * 2 ** 30 ? 1 : 0;
      if (level > warned) { warned = level; toast(`${level === 2 ? '⚠️ Speicher fast voll' : 'Speicher wird knapp'}: noch ${fmtBytes(free)} frei. Alte Projekte sichern/archivieren oder Medien im Data Center löschen.`, level === 2 ? 'error' : 'info'); }
    };
    check();
    const iv = setInterval(check, 5 * 60_000);
    return () => clearInterval(iv);
  }, []);
  // QR-Link vom iPad (…#cam=CODE) öffnet direkt das Kamera-Studio als Kamera
  const [camCode, setCamCode] = useState<string | undefined>(() => (location.hash.startsWith('#cam=') ? location.hash.slice(5) : undefined));
  useEffect(() => { if (camCode) useUI.getState().setModal('camera'); }, [camCode]);
  useEffect(() => { interruptedDownloads().then((r) => r?.length && setResume(r)); }, []);
  return (
    <div className="h-full w-full flex flex-col">
      {project ? <Editor /> : <Home />}
      <UpdateBanner />
      <AudioTrimmer />
      {project && <DragLayer />}
      {resume && !modal && (
        <div className="fixed inset-x-2 bottom-4 z-[80] mx-auto max-w-md panel shadow-2xl p-3 flex items-center gap-3" style={{ marginBottom: 'env(safe-area-inset-bottom)' }} data-testid="resume-banner">
          <span className="text-2xl">⬇️</span>
          <div className="flex-1 text-sm"><b>Downloads unterbrochen</b><div className="text-xs text-slate-400">Im WLAN fortsetzen?</div></div>
          <button className="opt" onClick={() => setResume(null)}>Später</button>
          <button className="opt-on" onClick={() => { setResumeNow(resume); setResume(null); useUI.getState().setModal('downloads'); }}>Fortsetzen</button>
        </div>
      )}
      <PlannerModal />
      {modal === 'workspace' && <Suspense fallback={null}><WorkspaceModal /></Suspense>}
      {modal === 'camera' && <CameraStudio code={camCode} onClose={() => { setCamCode(undefined); useUI.getState().setModal(null); }} />}
      <ItemSheet />
      <PlanBar />
      <TextQuickEdit />
      {modal === 'downloads' && <DownloadCenter autoResume={resumeNow} onClose={() => { setResumeNow(undefined); useUI.getState().setModal(null); }} />}
      <div className="fixed left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 items-center pointer-events-none" style={{ top: "calc(env(safe-area-inset-top) + 56px)" }}>
        {toasts.map((t) => (
          <div key={t.id} className={`px-4 py-2 rounded-xl shadow-xl text-sm font-medium ${t.kind === 'error' ? 'bg-hot text-white' : t.kind === 'ok' ? 'bg-ok text-ink-950' : 'bg-ink-600 text-white'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
