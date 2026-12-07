import { PROJECT_STATUS, statusOf } from '../library/projectCheck';
// Posting-Planer: Beiträge speichern, erinnern, teilen, Kalender-Eintrag
import { create } from 'zustand';
import { db } from '../db/db';
import { readFile, writeFile, deleteFile } from '../storage/files';
import { toast } from '../store/uiStore';
import { uid } from '../types';
import { buildPostText, duePosts, icsFor, suggestTime, type PlannedPost, type Platform } from './plannerCore';

export type Draft = Partial<PlannedPost> & { videoBlob?: Blob };

interface PlannerState {
  open: boolean;
  /** Beitrag, der gerade bearbeitet wird (null = Liste) */
  draft: Draft | null;
  show(draft?: Draft | null): void;
  close(): void;
  setDraft(d: Draft | null): void;
}
export const usePlanner = create<PlannerState>((set) => ({
  open: false, draft: null,
  show: (draft = null) => set({ open: true, draft }),
  close: () => set({ open: false, draft: null }),
  setDraft: (draft) => set({ draft }),
}));

export const listPosts = () => db.posts.orderBy('at').toArray();

/** Neuer Entwurf mit sinnvollen Vorgaben */
export function newDraft(p: Draft = {}): Draft {
  const last = lastPlatforms();
  return { at: suggestTime(), platforms: last, caption: '', tags: [], ...p };
}

const PKEY = 'seacut.planner.platforms';
function lastPlatforms(): Platform[] { try { return JSON.parse(localStorage.getItem(PKEY) || '') || ['tiktok']; } catch { return ['tiktok']; } }
function rememberPlatforms(p: Platform[]) { try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch { /* privat */ } }

/** Beitrag speichern (Video wird in den App-Speicher kopiert, damit es sicher noch da ist) */
export async function savePost(d: Draft): Promise<PlannedPost> {
  const id = d.id ?? uid();
  let videoPath = d.videoPath;
  if (d.videoBlob) {
    videoPath = `planner/${id}.mp4`;
    await writeFile(videoPath, d.videoBlob);
  }
  const old = d.id ? await db.posts.get(d.id) : undefined;
  const post: PlannedPost = {
    id, at: d.at ?? suggestTime(), platforms: d.platforms?.length ? d.platforms : ['tiktok'],
    caption: d.caption ?? '', tags: d.tags ?? [], title: d.title, videoPath, videoName: d.videoName, projectId: d.projectId,
    status: d.status ?? 'planned', postedAt: d.postedAt, createdAt: old?.createdAt ?? Date.now(),
  };
  // Wenn die Zeit geändert wurde, darf wieder erinnert werden
  if (old && old.at !== post.at) notified.delete(id);
  await db.posts.put(post);
  // Workspace: Projekt rückt beim Planen auf „Geplant“ (nur vorwärts)
  if (post.projectId && post.status === 'planned') {
    const pr = await db.projects.get(post.projectId).catch(() => undefined);
    const order = PROJECT_STATUS.map((x) => x.id as string);
    const cur = statusOf(pr?.status)?.id;
    if (pr && (!cur || order.indexOf(cur) < order.indexOf('geplant'))) await db.projects.update(pr.id, { status: 'geplant' }).catch(() => {});
  }
  rememberPlatforms(post.platforms);
  return post;
}

export async function deletePost(id: string) {
  const p = await db.posts.get(id);
  if (p?.videoPath?.startsWith('planner/')) await deleteFile(p.videoPath).catch(() => {});
  await db.posts.delete(id);
}

export async function markPosted(id: string, posted = true) {
  await db.posts.update(id, posted ? { status: 'posted', postedAt: Date.now() } : { status: 'planned', postedAt: undefined });
  const post = await db.posts.get(id);
  if (posted && post?.projectId) await db.projects.update(post.projectId, { status: 'gepostet' }).catch(() => {});
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/**
 * „Jetzt posten“: Text + Hashtags in die Zwischenablage, Video über das Teilen-Menü an TikTok/Instagram/… geben.
 * Dort nur noch einfügen und „Posten“ tippen.
 */
export async function sharePost(p: PlannedPost, platform?: Platform) {
  const text = buildPostText(p, platform ?? p.platforms[0]);
  const copied = await copyText(text);
  let file: File | null = null;
  if (p.videoPath) {
    try { const b = await readFile(p.videoPath); file = new File([b], (p.videoName || 'video').replace(/\.mp4$/i, '') + '.mp4', { type: 'video/mp4' }); }
    catch { toast('Das Video wurde nicht mehr gefunden – bitte neu auswählen', 'error'); }
  }
  try {
    if (file && (navigator as any).canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text, title: p.title });
    } else if (file) {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    toast(copied ? 'Text & Hashtags sind kopiert – in der App einfach einfügen' : 'Video geteilt', 'ok');
    return true;
  } catch (e: any) {
    if (e?.name !== 'AbortError') toast('Teilen ging nicht: ' + (e?.message || e), 'error');
    return false;
  }
}

/** Kalender-Eintrag laden (iPhone/iPad fragen dann „Zum Kalender hinzufügen“) */
export function addToCalendar(p: PlannedPost) {
  const blob = new Blob([icsFor(p)], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Posten ${new Date(p.at).toLocaleDateString('de-DE')}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ───────── Erinnerungen, solange die App offen ist ─────────
const notified = new Set<string>();
let timer = 0;

export async function askNotifications(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

async function check() {
  const due = duePosts(await listPosts(), Date.now(), notified);
  for (const p of due) {
    notified.add(p.id);
    const msg = `Zeit zum Posten: ${p.title || p.videoName || 'dein Video'}`;
    toast('⏰ ' + msg + ' – öffne den Planer', 'ok');
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker?.getRegistration?.();
        if (reg) await reg.showNotification('easyCut', { body: msg, tag: 'post-' + p.id });
        else new Notification('easyCut', { body: msg, tag: 'post-' + p.id });
      }
    } catch { /* Benachrichtigung nicht möglich */ }
  }
}

/** Einmal beim Start aufrufen: prüft jede halbe Minute, ob etwas gepostet werden soll */
export function startReminders() {
  if (timer) return;
  // Beim Start nicht für alte, längst verpasste Beiträge piepen – nur für die letzten 12 Stunden
  void listPosts().then((l) => { for (const p of l) if (p.at < Date.now() - 12 * 3600_000) notified.add(p.id); }).then(check);
  timer = window.setInterval(check, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
}
