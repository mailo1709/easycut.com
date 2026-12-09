import { registerSW } from 'virtual:pwa-register';

export const APP_VERSION = __APP_VERSION__;
export const BUILD_DATE = __BUILD_DATE__;

/** Zeitpunkt des App-Starts – Updates direkt nach dem Öffnen werden automatisch aktiviert */
export const STARTED_AT = Date.now();

export type SwState = { offlineReady: boolean; needRefresh: boolean };
const listeners = new Set<(s: SwState) => void>();
let state: SwState = { offlineReady: false, needRefresh: false };
const set = (p: Partial<SwState>) => { state = { ...state, ...p }; listeners.forEach((l) => l(state)); };

let update: ((reload?: boolean) => Promise<void>) | null = null;
let registration: ServiceWorkerRegistration | undefined;
export function initPwa() {
  if (!('serviceWorker' in navigator)) return;
  update = registerSW({
    immediate: true,
    onOfflineReady: () => set({ offlineReady: true }),
    // Neue Version liegt bereit → Banner anzeigen (kein automatisches Neuladen mitten im Schnitt)
    onNeedRefresh: () => set({ needRefresh: true }),
    onRegisteredSW: (_url, reg) => {
      if (reg?.active) set({ offlineReady: true });
      if (!reg) return;
      registration = reg;
      // Stündlich und beim Zurückkehren in die App nach Updates sehen – nur wenn online
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      setInterval(check, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    },
  });
}
export function onSwState(fn: (s: SwState) => void) { listeners.add(fn); fn(state); return () => listeners.delete(fn); }
/** Neue Version aktivieren und neu laden (vorher speichern!) */
export function applyUpdate() {
  let done = false;
  const reload = () => { if (!done) { done = true; window.location.reload(); } };
  navigator.serviceWorker?.addEventListener('controllerchange', reload);
  update?.(true);
  setTimeout(reload, 3000); // Rückfall, falls kein controllerchange kommt
}

/** Welche Version liegt gerade online? (version.json wird nie vorab gecacht) */
export async function onlineVersion(): Promise<string | null> {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return String((await r.json()).version || '') || null;
  } catch { return null; }
}

export type UpdateCheck = { local: string; online: string | null; status: 'aktuell' | 'bereit' | 'laedt' | 'offline' | 'haengt' };
/** Nach Update suchen: online-Version vergleichen und den Service Worker anstoßen */
export async function checkForUpdate(): Promise<UpdateCheck> {
  const online = await onlineVersion();
  if (!online) return { local: APP_VERSION, online: null, status: 'offline' };
  if (online === APP_VERSION) return { local: APP_VERSION, online, status: 'aktuell' };
  if (state.needRefresh || registration?.waiting) return { local: APP_VERSION, online, status: 'bereit' };
  try { await registration?.update(); } catch { /* egal */ }
  // Bis zu 30 s warten, ob die neue Version fertig geladen ist
  for (let i = 0; i < 30; i++) {
    if (state.needRefresh || registration?.waiting) return { local: APP_VERSION, online, status: 'bereit' };
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { local: APP_VERSION, online, status: registration?.installing ? 'laedt' : 'haengt' };
}

/**
 * Notausgang, wenn eine neue Version nicht ankommt: Offline-Kopie der App (Service Worker + App-Cache) entfernen
 * und frisch laden. Projekte, Medien, Stimmen und KI-Modelle liegen woanders und bleiben erhalten.
 */
export async function reinstallApp() {
  try { for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) await r.unregister(); } catch { /* egal */ }
  try { for (const k of await caches.keys()) if (/workbox|precache/.test(k)) await caches.delete(k); } catch { /* egal */ }
  const u = new URL(location.href);
  u.searchParams.set('v', String(Date.now()));
  location.replace(u.toString());
}
