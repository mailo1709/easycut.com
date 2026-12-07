// Posting-Planer: Liste aller geplanten Beiträge + Bearbeiten (Zeit, Plattformen, Text, Hashtags)
import { useEffect, useRef, useState } from 'react';
import Modal from '../Modal';
import { useLive } from '../../hooks/useLive';
import { db } from '../../db/db';
import { toast } from '../../store/uiStore';
import { useFileUrl } from '../../hooks/useFileUrl';
import { PLATFORMS, TAG_SUGGESTIONS, buildPostText, checkPost, groupByDay, parseTags, toLocalInput, fromLocalInput, type Platform, type PlannedPost } from '../../planner/plannerCore';
import { suggestPost, type PostSuggestion } from '../../planner/suggest';
import { useProject } from '../../store/projectStore';
import { useLlmRun, AiLive } from '../AiDraftBox';
import { parsePost, postPrompt } from '../../ai/llmPrompts';
import { usePlanner, savePost, deletePost, markPosted, sharePost, addToCalendar, askNotifications, newDraft, type Draft } from '../../planner/planner';

const PL_IDS = Object.keys(PLATFORMS) as Platform[];
const fmtTimeOfDay = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export default function PlannerModal() {
  const { open, draft, close, setDraft } = usePlanner();
  if (!open) return null;
  return (
    <Modal title={draft ? (draft.id ? 'Beitrag bearbeiten' : 'Neuer Beitrag') : 'Posting-Planer'} onClose={() => (draft ? setDraft(null) : close())} wide>
      <div data-testid="planner">{draft ? <PostEditor draft={draft} onDone={() => setDraft(null)} /> : <PostList />}</div>
    </Modal>
  );
}

function PostList() {
  const posts = useLive(() => db.posts.orderBy('at').toArray(), [], []);
  const [showDone, setShowDone] = useState(false);
  const planned = posts.filter((p) => p.status === 'planned');
  const done = posts.filter((p) => p.status === 'posted');
  const groups = groupByDay(showDone ? done : planned);
  const [notif, setNotif] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-300">
        Hier planst du, wann welches Video wohin soll. Zur geplanten Zeit erinnert dich easyCut. Mit einem Tipp auf <b>Jetzt posten</b> geht das Video an TikTok oder Instagram, und Text und Hashtags sind schon kopiert.
      </p>
      <button className="btn-primary !py-3" onClick={() => usePlanner.getState().setDraft(newDraft())} data-testid="post-new">＋ Neuen Beitrag planen</button>
      {notif === 'default' && (
        <button className="opt justify-center" onClick={async () => { await askNotifications(); setNotif(Notification.permission); }} data-testid="post-notify">🔔 Erinnerungen erlauben</button>
      )}
      <div className="flex gap-1.5">
        <button className={!showDone ? 'opt-on' : 'opt'} onClick={() => setShowDone(false)}>Geplant ({planned.length})</button>
        <button className={showDone ? 'opt-on' : 'opt'} onClick={() => setShowDone(true)} data-testid="post-tab-done">Gepostet ({done.length})</button>
      </div>
      {groups.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">{showDone ? 'Noch nichts gepostet.' : 'Noch nichts geplant. Tipp oben auf „Neuen Beitrag planen“.'}</p>}
      {groups.map((g) => (
        <div key={g.key} className="flex flex-col gap-2">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{g.label}</div>
          {g.posts.map((p) => <PostCard key={p.id} p={p} />)}
        </div>
      ))}
      <p className="text-xs text-slate-500">
        Gut zu wissen: Solange easyCut offen ist, meldet es sich zur geplanten Zeit. Damit du auch bei geschlossener App erinnert wirst, tippe bei einem Beitrag auf <b>In Kalender</b>. Dann erinnert dich dein iPhone oder iPad über die Kalender-App.
      </p>
    </div>
  );
}

function PostCard({ p }: { p: PlannedPost }) {
  const late = p.status === 'planned' && p.at < Date.now();
  return (
    <div className={`panel p-3 flex flex-col gap-2 ${late ? '!border-warn/70' : ''}`} data-testid="post-card">
      <div className="flex items-center gap-2">
        <span className="text-lg font-bold tabular-nums">{fmtTimeOfDay(p.at)}</span>
        <div className="flex gap-1 flex-wrap">{p.platforms.map((x) => <span key={x} className="text-[11px] px-2 py-0.5 rounded-full bg-ink-700">{PLATFORMS[x].label}</span>)}</div>
        {late && <span className="text-[11px] text-warn font-semibold">jetzt dran</span>}
        <span className="flex-1" />
        <span className="text-xs text-slate-500 truncate max-w-[40%]">{p.videoName || (p.videoPath ? 'Video' : 'kein Video')}</span>
      </div>
      {p.title && <div className="text-sm font-semibold">{p.title}</div>}
      <div className="text-sm text-slate-300 whitespace-pre-wrap line-clamp-3">{buildPostText(p) || <span className="text-slate-500">Kein Text</span>}</div>
      <div className="flex flex-wrap gap-1.5">
        {p.status === 'planned' ? (
          <>
            <button className="btn-primary !min-h-[40px]" onClick={async () => { if (await sharePost(p)) await markPosted(p.id); }} data-testid="post-share">Jetzt posten</button>
            <button className="opt" onClick={() => usePlanner.getState().setDraft({ ...p })} data-testid="post-edit">Bearbeiten</button>
            <button className="opt" onClick={() => addToCalendar(p)} data-testid="post-ics">In Kalender</button>
            <button className="opt" onClick={() => markPosted(p.id)} data-testid="post-done">Erledigt</button>
          </>
        ) : (
          <button className="opt" onClick={() => markPosted(p.id, false)}>Wieder planen</button>
        )}
        <button className="opt !text-hot" onClick={() => { if (confirm('Diesen Beitrag löschen?')) void deletePost(p.id); }} data-testid="post-delete">Löschen</button>
      </div>
    </div>
  );
}

function PostEditor({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const [d, setD] = useState<Draft>(draft);
  const [tagText, setTagText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const savedUrl = useFileUrl(!d.videoBlob ? d.videoPath : undefined);
  useEffect(() => {
    if (!d.videoBlob) { setBlobUrl(null); return; }
    const u = URL.createObjectURL(d.videoBlob); setBlobUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [d.videoBlob]);
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const tags = d.tags ?? [];
  const addTags = (list: string[]) => up({ tags: parseTags([...tags, ...list].join(' ')) });
  const [sugg, setSugg] = useState<PostSuggestion | null>(null);
  const loadProject = async () => {
    const open = useProject.getState().project;
    const p = d.projectId && d.projectId !== open?.id ? await db.projects.get(d.projectId) : open ?? (await db.projects.orderBy('updatedAt').last());
    if (!p) return null;
    const ids = [...new Set(p.data.clips.map((c) => c.assetId).filter(Boolean) as string[])];
    const assets = (await db.assets.bulkGet(ids)).filter((a) => !!a) as any[];
    return { p, assets };
  };
  const ai = useLlmRun();
  const aiDraft = ai.result ? parsePost(ai.result.text) : null;
  const aiWrite = async () => {
    const pr = await loadProject();
    const keywords = [...new Set((pr?.assets ?? []).flatMap((a: any) => a.tags ?? []))] as string[];
    await ai.run(postPrompt({ name: pr?.p.name, caption: d.caption, keywords, platforms: d.platforms }), 140);
  };
  const suggest = async () => {
    const pr = await loadProject();
    if (!pr) { toast('Kein Projekt gefunden – öffne zuerst ein Projekt', 'error'); return; }
    const { p, assets } = pr;
    const s = suggestPost(p.name, p.data, assets);
    setSugg(s);
    up({ caption: d.caption?.trim() ? d.caption : s.caption, title: d.title?.trim() ? d.title : s.titles[0], projectId: d.projectId ?? p.id });
    if (!tags.length) addTags(s.tags);
    toast('Vorschläge eingesetzt – alles frei änderbar', 'ok');
  };
  const full = { caption: d.caption ?? '', tags, platforms: d.platforms ?? [], at: d.at ?? Date.now(), title: d.title };
  const warnings = checkPost(full);
  const videoUrl = blobUrl ?? savedUrl;

  const save = async () => {
    const pending = parseTags(tagText);
    const p = await savePost({ ...d, tags: parseTags([...tags, ...pending].join(' ')) });
    toast(`Geplant für ${new Date(p.at).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, 'ok');
    onDone();
  };

  return (
    <div className="flex flex-col gap-4" data-testid="post-editor">
      {/* 1. Video */}
      <section className="flex gap-3 items-center">
        <div className="w-20 aspect-[9/16] rounded-lg bg-black overflow-hidden grid place-items-center shrink-0">
          {videoUrl ? <video src={videoUrl} muted playsInline className="w-full h-full object-cover" /> : <span className="text-xs text-slate-500 text-center px-1">kein Video</span>}
        </div>
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="text-sm font-semibold">1. Video</div>
          <div className="text-xs text-slate-400 truncate">{d.videoName || 'Noch keins ausgewählt (geht auch später)'}</div>
          <button className="opt" onClick={() => fileRef.current?.click()} data-testid="post-pick-video">Video auswählen</button>
          <input ref={fileRef} type="file" accept="video/*" hidden data-testid="post-video-input" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) up({ videoBlob: f, videoName: f.name });
          }} />
        </div>
      </section>

      {/* 2. Wann */}
      <section className="flex flex-col gap-1.5">
        <div className="text-sm font-semibold">2. Wann soll es online gehen?</div>
        <input type="datetime-local" className="field !py-2.5" value={toLocalInput(d.at ?? Date.now())} onChange={(e) => up({ at: fromLocalInput(e.target.value) })} data-testid="post-time" />
        <div className="flex gap-1.5 flex-wrap">
          {[['In 1 Std.', () => Date.now() + 3600_000], ['Heute 19 Uhr', () => { const x = new Date(); x.setHours(19, 0, 0, 0); return x.getTime(); }], ['Morgen 12 Uhr', () => { const x = new Date(); x.setDate(x.getDate() + 1); x.setHours(12, 0, 0, 0); return x.getTime(); }], ['Morgen 19 Uhr', () => { const x = new Date(); x.setDate(x.getDate() + 1); x.setHours(19, 0, 0, 0); return x.getTime(); }]].map(([l, f]) => (
            <button key={l as string} className="opt !text-xs" onClick={() => up({ at: (f as () => number)() })}>{l as string}</button>
          ))}
        </div>
      </section>

      {/* 3. Wohin */}
      <section className="flex flex-col gap-1.5">
        <div className="text-sm font-semibold">3. Wohin?</div>
        <div className="flex gap-1.5 flex-wrap">
          {PL_IDS.map((id) => {
            const on = d.platforms?.includes(id);
            return <button key={id} className={on ? 'opt-on' : 'opt'} data-testid={`post-pl-${id}`}
              onClick={() => up({ platforms: on ? d.platforms!.filter((x) => x !== id) : [...(d.platforms ?? []), id] })}>{PLATFORMS[id].label}</button>;
          })}
        </div>
        {d.platforms?.[0] && <div className="text-xs text-slate-500">Tipp: {PLATFORMS[d.platforms[0]].tip}</div>}
      </section>

      {/* 4. Text */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2"><div className="text-sm font-semibold flex-1">4. Text</div><button className="opt !min-h-[34px] !text-xs" onClick={suggest} data-testid="post-suggest">✨ Vorschläge aus dem Projekt</button><button className="opt !min-h-[34px] !text-xs" disabled={ai.running} onClick={aiWrite} data-testid="post-ai">🧠 KI-Text</button></div>
        <AiLive ai={ai} testid="post-ai-box" />
        {aiDraft && !ai.running && (aiDraft.title || aiDraft.caption || aiDraft.tags.length > 0) && (
          <div className="flex gap-1.5">
            <button className="opt-on flex-1" data-testid="post-ai-apply" onClick={() => {
              up({ ...(aiDraft.title ? { title: aiDraft.title } : {}), ...(aiDraft.caption ? { caption: aiDraft.caption } : {}) });
              if (aiDraft.tags.length) addTags(aiDraft.tags);
              ai.reset(); toast('KI-Entwurf übernommen – bitte noch mal lesen', 'ok');
            }}>Übernehmen{aiDraft.tags.length ? ` (+${aiDraft.tags.length} Hashtags)` : ''}</button>
            <button className="opt" onClick={() => ai.reset()} data-testid="post-ai-discard">Verwerfen</button>
          </div>
        )}
        {sugg && sugg.titles.length > 0 && (
          <div className="flex flex-wrap gap-1.5" data-testid="post-titles">
            <span className="text-[11px] text-slate-400 self-center">Titel:</span>
            {sugg.titles.map((t) => <button key={t} className={d.title === t ? 'opt-on !min-h-[30px] !text-[11px]' : 'opt !min-h-[30px] !text-[11px]'} onClick={() => up({ title: t })}>{t}</button>)}
          </div>
        )}
        {(d.platforms?.includes('youtube') || !!sugg) && (
          <input className="field" placeholder="Titel (für YouTube)" value={d.title ?? ''} onChange={(e) => up({ title: e.target.value })} data-testid="post-title" />
        )}
        <textarea className="field min-h-[90px]" placeholder="Was passiert im Video? z. B. „Sonnenuntergang auf Deck 12 🌅“" value={d.caption ?? ''} onChange={(e) => up({ caption: e.target.value })} data-testid="post-caption" />
        <div className="text-[11px] text-slate-500 text-right tabular-nums">{buildPostText(full).length} Zeichen</div>
      </section>

      {/* 5. Hashtags */}
      <section className="flex flex-col gap-1.5">
        <div className="text-sm font-semibold">5. Hashtags</div>
        <div className="flex flex-wrap gap-1.5" data-testid="post-tags">
          {tags.map((t) => (
            <button key={t} className="px-2.5 h-8 rounded-full bg-white text-black text-xs font-medium" onClick={() => up({ tags: tags.filter((x) => x !== t) })} aria-label={`#${t} entfernen`}>#{t} ✕</button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <input className="field flex-1" placeholder="#urlaub #meer …" value={tagText} onChange={(e) => setTagText(e.target.value)} data-testid="post-tag-input"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTags(parseTags(tagText)); setTagText(''); } }} />
          <button className="opt" onClick={() => { addTags(parseTags(tagText)); setTagText(''); }} data-testid="post-tag-add">Hinzufügen</button>
        </div>
        <div className="flex flex-col gap-1">
          {TAG_SUGGESTIONS.map((s) => (
            <div key={s.label} className="flex items-center gap-1.5 overflow-x-auto scroll-thin pb-0.5">
              <button className="text-[11px] text-slate-400 shrink-0 w-20 text-left underline decoration-dotted" onClick={() => addTags(s.tags)} data-testid={`post-sugg-${s.label}`}>{s.label} +alle</button>
              {s.tags.filter((t) => !tags.some((x) => x.toLowerCase() === t)).map((t) => (
                <button key={t} className="shrink-0 px-2 h-7 rounded-full border border-ink-600 text-[11px] text-slate-300" onClick={() => addTags([t])}>#{t}</button>
              ))}
            </div>
          ))}
        </div>
      </section>

      {warnings.length > 0 && (
        <div className="rounded-lg border border-warn/60 bg-warn/10 p-2 text-xs text-warn flex flex-col gap-0.5" data-testid="post-warnings">
          {warnings.map((w) => <span key={w}>• {w}</span>)}
        </div>
      )}

      <div className="flex gap-2 sticky bottom-0 bg-ink-800 pt-2">
        <button className="opt flex-1 justify-center" onClick={onDone}>Abbrechen</button>
        <button className="btn-primary flex-[2] !py-3" disabled={!d.platforms?.length} onClick={save} data-testid="post-save">Planen</button>
      </div>
    </div>
  );
}
