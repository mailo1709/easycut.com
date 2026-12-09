import { useEffect, useState } from 'react';
import Modal from '../Modal';
import { storageInfo, requestPersist, fmtBytes, type StorageInfo } from '../../storage/persist';
import { hapticsEnabled } from '../../ui/haptics';
import { APP_VERSION, BUILD_DATE } from '../../pwa';
import UpdateCheck from './UpdateCheck';
import { db } from '../../db/db';
import { toast } from '../../store/uiStore';
import StorageOverview from './StorageOverview';
import KeyboardModal from '../KeyboardModal';

export default function SettingsModal({ onClose, onLibrary }: { onClose: () => void; onLibrary: () => void }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [hap, setHap] = useState(hapticsEnabled());
  const [overview, setOverview] = useState(false);
  const [keys, setKeys] = useState(false);
  useEffect(() => { storageInfo().then(setInfo); }, []);
  return (
    <Modal title="⚙️ Einstellungen" onClose={onClose}>
      <div className="flex flex-col gap-4" data-testid="settings">
        <section className="flex flex-col gap-1.5">
          <div className="label">Speicher</div>
          {info && <div className="text-sm">{fmtBytes(info.usage)} von {fmtBytes(info.quota)} belegt · {info.persisted ? '✅ dauerhaft geschützt' : '⚠️ nicht dauerhaft geschützt'}</div>}
          <button className="opt self-start" onClick={() => setOverview(true)} data-testid="open-storage">📊 Was belegt wie viel Platz?</button>
          {info && !info.persisted && <button className="opt self-start" onClick={async () => { const ok = await requestPersist(); toast(ok ? 'Speicher ist jetzt geschützt' : 'Tipp: easyCut zum Home-Bildschirm hinzufügen und von dort öffnen', ok ? 'ok' : 'info'); setInfo(await storageInfo()); }}>Speicher schützen</button>}
        </section>
        <section className="flex items-center justify-between">
          <div><div className="text-sm font-semibold">Vibration (Haptik)</div><div className="text-[11px] text-slate-400">Kurzes Ruckeln beim Schneiden und Einrasten</div></div>
          <button className={hap ? 'opt-on' : 'opt'} data-testid="haptics-toggle" onClick={() => { const n = !hap; localStorage.setItem('seacut.haptics', n ? 'on' : 'off'); setHap(n); }}>{hap ? 'An' : 'Aus'}</button>
        </section>
        <section className="flex items-center justify-between">
          <div><div className="text-sm font-semibold">Tastenkürzel (Magic Keyboard)</div><div className="text-[11px] text-slate-400">Alle Kürzel ansehen und frei belegen</div></div>
          <button className="opt" onClick={() => setKeys(true)} data-testid="open-keys">⌨️ Tastatur</button>
        </section>
        <UpdateCheck />
        <section className="flex flex-col gap-1.5">
          <div className="label">Sicherung</div>
          <button className="opt self-start" onClick={() => { onClose(); onLibrary(); }}>Sicherung erstellen / wiederherstellen → Data Center</button>
        </section>
        <section className="flex flex-col gap-1.5">
          <div className="label">Gefahrenzone</div>
          <button className="opt self-start !text-hot" onClick={async () => {
            if (!confirm('ALLE Projekte, Medien und Einstellungen löschen?')) return;
            if (prompt('Zur Sicherheit: tippe LÖSCHEN') !== 'LÖSCHEN') return;
            await db.delete();
            try { const root = await navigator.storage.getDirectory(); for await (const k of (root as any).keys()) await root.removeEntry(k, { recursive: true }); } catch { /* egal */ }
            localStorage.clear();
            location.reload();
          }}>Alles löschen</button>
        </section>
        <div className="text-[11px] text-slate-500">easyCut v{APP_VERSION} · {BUILD_DATE} · offline, ohne Konto, ohne Werbung, ohne Tracking</div>
      </div>
      {overview && <StorageOverview onClose={() => setOverview(false)} />}
      {keys && <KeyboardModal onClose={() => setKeys(false)} />}
    </Modal>
  );
}
