// Geräte-Check: misst echt, was dieses Gerät für easyCut kann (keine Schätzwerte).
// Hilft bei Problemen wie „Download bleibt bei 0 MB“ oder „Export geht nicht“.
import { opfsWritable, hasOpfs } from '../storage/files';
import { storageInfo, fmtBytes } from '../storage/persist';
import { llmSupport } from '../ai/llmModel';
import { pickVideoConfig } from '../export/exporter';

export type CheckLevel = 'ok' | 'warn' | 'bad';
export interface CheckRow { id: string; label: string; level: CheckLevel; text: string }

export async function deviceCheck(): Promise<CheckRow[]> {
  const rows: CheckRow[] = [];
  // 1. Wohin werden Dateien gespeichert?
  const opfs = await hasOpfs();
  const writes = opfs && (await opfsWritable());
  rows.push(writes
    ? { id: 'store', label: 'Datei-Speicher', level: 'ok', text: 'schreibt normal (schnellster Weg)' }
    : { id: 'store', label: 'Datei-Speicher', level: 'warn', text: opfs ? 'antwortet nicht – Ausweich auf App-Datenbank aktiv (funktioniert, etwas langsamer)' : 'nicht vorhanden – App-Datenbank wird genutzt' });
  // 2. Platz + dauerhaft
  const s = await storageInfo();
  const free = Math.max(0, s.quota - s.usage);
  rows.push({ id: 'free', label: 'Freier Platz für die App', level: free > 5e9 ? 'ok' : free > 1.5e9 ? 'warn' : 'bad', text: `${fmtBytes(free)} frei · ${fmtBytes(s.usage)} belegt` });
  rows.push(s.persisted
    ? { id: 'persist', label: 'Dauerhaft speichern', level: 'ok', text: 'an – der Browser löscht nichts von selbst' }
    : { id: 'persist', label: 'Dauerhaft speichern', level: 'warn', text: 'aus – unten bei „Speicher“ antippen. Auf dem iPad hilft „Zum Home-Bildschirm“.' });
  // 3. Internet
  rows.push({ id: 'net', label: 'Internet', level: navigator.onLine ? 'ok' : 'warn', text: navigator.onLine ? 'verbunden (nur für Downloads nötig)' : 'offline – Bearbeiten geht, Downloads nicht' });
  // 4. Sprach-KI
  const g = await llmSupport();
  rows.push({ id: 'gpu', label: 'Grafikchip für Sprach-KI', level: g.ok ? 'ok' : 'warn', text: g.why });
  // 5. Export
  let h264 = false, hevc = false;
  try { h264 = !!(await pickVideoConfig(1920, 1080, 30, 8e6)); } catch { /* nein */ }
  try { hevc = !!(await pickVideoConfig(1920, 1080, 30, 8e6, 'hevc')); } catch { /* nein */ }
  rows.push({ id: 'export', label: 'Video-Export (MP4)', level: h264 ? 'ok' : 'warn', text: h264 ? `schnell über den Videochip${hevc ? ' · auch HEVC' : ''}` : 'kein Videochip-Export – langsamerer Ersatzweg wird genutzt' });
  // 6. App-Modus
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  rows.push({ id: 'pwa', label: 'Als App installiert', level: standalone ? 'ok' : 'warn', text: standalone ? 'ja – läuft wie eine eigene App' : 'nein – im Browser. Teilen → „Zum Home-Bildschirm“ für mehr Speicher-Schutz' });
  return rows;
}
