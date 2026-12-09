import { useState } from 'react';
import { APP_VERSION, checkForUpdate, applyUpdate, reinstallApp, type UpdateCheck as Res } from '../../pwa';
import { saveNow } from '../../store/projectStore';

const TEXT: Record<Res['status'], string> = {
  aktuell: 'Du hast die neueste Version.',
  bereit: 'Neue Version ist geladen – jetzt aktivieren.',
  laedt: 'Neue Version wird noch geladen – gleich noch einmal prüfen.',
  haengt: 'Die neue Version kommt nicht an. „Neu installieren“ hilft – Projekte und Medien bleiben erhalten.',
  offline: 'Kein Internet – Prüfen geht nur online.',
};

/** Einstellungen: Version vergleichen, Update aktivieren, notfalls App-Kopie neu installieren */
export default function UpdateCheck() {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Res | null>(null);
  return (
    <section className="flex flex-col gap-1.5" data-testid="update-check">
      <div className="label">App-Version</div>
      <div className="text-sm">Auf diesem Gerät: <b data-testid="uc-local">{APP_VERSION}</b>{r?.online && <> · online: <b data-testid="uc-online">{r.online}</b></>}</div>
      {r && <div className={`text-xs ${r.status === 'aktuell' ? 'text-ok' : 'text-warn'}`} data-testid="uc-status" data-status={r.status}>{TEXT[r.status]}</div>}
      <div className="flex flex-wrap gap-2">
        <button className="opt" disabled={busy} onClick={async () => { setBusy(true); try { setR(await checkForUpdate()); } finally { setBusy(false); } }} data-testid="uc-check">{busy ? 'Suche …' : '🔄 Nach Update suchen'}</button>
        {r?.status === 'bereit' && <button className="opt-on" onClick={async () => { await saveNow().catch(() => {}); applyUpdate(); }} data-testid="uc-apply">Jetzt aktualisieren</button>}
        {(r?.status === 'haengt' || r?.status === 'laedt') && <button className="opt-on" onClick={async () => { await saveNow().catch(() => {}); await reinstallApp(); }} data-testid="uc-reinstall">Neu installieren</button>}
      </div>
    </section>
  );
}
