// Creator-Workspace (C1): Projekt-Pipeline, Ideen, Aufgaben, Einnahmenbuch, Kooperationen, Fristen.
// iPad zuerst: Vollbild, Menü links, Eingabe und Liste nebeneinander. Alles bleibt auf dem Gerät.
import { useLlmRun, AiLive } from '../AiDraftBox';
import { cleanScript, scriptPrompt } from '../../ai/llmPrompts';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { db } from '../../db/db';
import { useLive } from '../../hooks/useLive';
import { useUI, toast } from '../../store/uiStore';
import { useProject, createProject } from '../../store/projectStore';
import { PROJECT_STATUS, statusOf } from '../../library/projectCheck';
import { shareOrDownload } from '../../ui/share';
import StatsPanel from './StatsPanel';
import { addItem, updateItem, deleteItem, importMoneyFile } from '../../workspace/workspace';
import {
  COOP_STATUS, MONEY_STATUS, daysLabel, deadlines, fmtDate, fmtEuro, fromDateInput, inYear, moneySums, moneyToCsv, parseAmount, parseTagList, toDateInput,
  type Coop, type CoopStatus, type Idea, type Money, type MoneyStatus, type Task, type WorkItem,
} from '../../workspace/workspaceCore';

type Tab = 'pipeline' | 'ideen' | 'aufgaben' | 'geld' | 'koop' | 'fristen' | 'statistik';
const TABS: { id: Tab; icon: string; label: string }[] = [
  { id: 'pipeline', icon: '🎬', label: 'Projekte' },
  { id: 'ideen', icon: '💡', label: 'Ideen' },
  { id: 'aufgaben', icon: '✅', label: 'Aufgaben' },
  { id: 'fristen', icon: '⏰', label: 'Fristen' },
  { id: 'geld', icon: '💶', label: 'Einnahmen' },
  { id: 'koop', icon: '🤝', label: 'Kooperationen' },
  { id: 'statistik', icon: '📊', label: 'Statistik' },
];

export default function WorkspaceModal() {
  const [tab, setTab] = useState<Tab>('pipeline');
  const items = useLive(() => db.work.toArray(), [], [] as WorkItem[]);
  const projects = useLive(() => db.projects.orderBy('updatedAt').reverse().toArray(), [], []);
  const close = () => useUI.getState().setModal(null);
  const dl = useMemo(() => deadlines(items), [items]);
  const urgent = dl.filter((d) => d.days <= 3).length;
  const of = <K extends WorkItem['kind']>(k: K) => items.filter((i) => i.kind === k) as Extract<WorkItem, { kind: K }>[];
  return (
    <div className="fixed inset-0 z-[90] bg-ink-900 flex flex-col" data-testid="workspace" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <header className="flex items-center gap-3 px-4 h-14 border-b border-ink-700 shrink-0">
        <h2 className="font-bold text-lg flex-1">Creator-Workspace</h2>
        <span className="text-xs text-slate-500 hidden sm:inline">Nur auf diesem Gerät · in der Datensicherung enthalten</span>
        <button className="opt" onClick={close} data-testid="ws-close" aria-label="Schließen">✕</button>
      </header>
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        <nav className="flex md:flex-col gap-1 p-2 md:w-52 shrink-0 overflow-x-auto md:overflow-visible border-b md:border-b-0 md:border-r border-ink-700">
          {TABS.map((t) => (
            <button key={t.id} className={`${tab === t.id ? 'opt-on' : 'opt'} md:!justify-start md:w-full !min-h-[52px]`} onClick={() => setTab(t.id)} data-testid={`ws-tab-${t.id}`}>
              <span className="text-lg">{t.icon}</span> {t.label}
              {t.id === 'fristen' && urgent > 0 && <span className="ml-auto chip !bg-hot !text-white">{urgent}</span>}
            </button>
          ))}
        </nav>
        <main className="flex-1 min-w-0 overflow-y-auto p-3 md:p-5">
          {tab === 'pipeline' && <Pipeline projects={projects} />}
          {tab === 'ideen' && <Ideas list={of('idea')} />}
          {tab === 'aufgaben' && <Tasks list={of('task')} projects={projects} />}
          {tab === 'fristen' && <Deadlines list={dl} onGo={setTab} />}
          {tab === 'geld' && <MoneyBook list={of('money')} coops={of('coop')} />}
          {tab === 'koop' && <Coops list={of('coop')} money={of('money')} />}
          {tab === 'statistik' && <StatsPanel />}
        </main>
      </div>
    </div>
  );
}

/** iPad: Eingabe links, Liste rechts; schmal: untereinander */
function Split({ form, children }: { form: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(300px,380px)_1fr] items-start">
      <div className="panel p-3 flex flex-col gap-2 lg:sticky lg:top-0">{form}</div>
      <div className="flex flex-col gap-2 min-w-0">{children}</div>
    </div>
  );
}
const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="flex flex-col gap-1"><span className="label">{label}</span>{children}</label>;
const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-slate-500 py-8 text-center">{children}</p>;
const Del = ({ onClick, testid }: { onClick: () => void; testid: string }) => <button className="opt !min-w-[44px]" title="Löschen" aria-label="Löschen" data-testid={testid} onClick={() => { if (confirm('Wirklich löschen?')) onClick(); }}>🗑</button>;

// ── Projekte nach Arbeitsschritt ──
function Pipeline({ projects }: { projects: import('../../types').Project[] }) {
  const act = projects.filter((p) => !p.archived);
  const cols = [...PROJECT_STATUS.map((s) => ({ id: s.id as string, label: s.label, color: s.color })), { id: '', label: 'Ohne Status', color: '#64748b' }];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-400">Jedes Projekt durchläuft: Idee → Skript → Aufnahme → Schnitt → Kontrolle → Geplant → Veröffentlicht → Analyse. Wenn du einen Beitrag im Posting-Planer einplanst, springt das Projekt auf „Geplant“. Beim Posten springt es auf „Veröffentlicht“.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cols.map((c) => {
          const list = act.filter((p) => (statusOf(p.status)?.id ?? '') === c.id);
          if (!c.id && !list.length) return null;
          return (
            <section key={c.id || 'none'} className="panel p-2 flex flex-col gap-1.5 min-w-0" data-testid={`ws-pipe-${c.id || 'none'}`}>
              <div className="flex items-center gap-2 px-1"><span style={{ color: c.color }}>●</span><b className="text-sm">{c.label}</b><span className="text-xs text-slate-500 ml-auto">{list.length}</span></div>
              {list.map((p) => (
                <div key={p.id} className="bg-ink-900 rounded-lg p-2 flex flex-col gap-1.5" data-testid="ws-pipe-item">
                  <button className="text-left text-sm font-semibold truncate" onClick={() => { useUI.getState().setModal(null); useProject.getState().open(p); }} title="Öffnen">{p.name}</button>
                  <select className="field !py-2" value={statusOf(p.status)?.id ?? ''} data-testid="ws-pipe-select" aria-label={`Status von ${p.name}`}
                    onChange={(e) => db.projects.update(p.id, { status: (e.target.value || undefined) as any })}>
                    <option value="">– ohne –</option>
                    {PROJECT_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
              ))}
              {!list.length && <span className="text-xs text-slate-600 px-1 py-2">–</span>}
            </section>
          );
        })}
      </div>
      {!act.length && <Empty>Noch keine Projekte.</Empty>}
    </div>
  );
}

// ── Ideen-Datenbank ──
function Ideas({ list }: { list: Idea[] }) {
  const [title, setTitle] = useState(''), [notes, setNotes] = useState(''), [tags, setTags] = useState(''), [q, setQ] = useState('');
  const words = q.toLowerCase().trim();
  const shown = [...list].sort((a, b) => b.createdAt - a.createdAt).filter((i) => !words || (i.title + ' ' + i.notes + ' ' + i.tags.join(' ')).toLowerCase().includes(words));
  const allTags = [...new Set(list.flatMap((i) => i.tags))].sort();
  return (
    <Split form={<>
      <b>Neue Idee</b>
      <Field label="Titel"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Kabinen-Tour Deck 9" data-testid="ws-idea-title" /></Field>
      <Field label="Notizen"><textarea className="field min-h-[90px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Hook, Ablauf, Musik …" data-testid="ws-idea-notes" /></Field>
      <Field label="Schlagwörter (mit Komma)"><input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="kreuzfahrt, tipps" data-testid="ws-idea-tags" /></Field>
      <button className="btn-primary !py-3" disabled={!title.trim()} data-testid="ws-idea-add" onClick={async () => { const it = { kind: 'idea' as const, title: title.trim(), notes: notes.trim(), tags: parseTagList(tags) }; setTitle(''); setNotes(''); setTags(''); await addItem<Idea>(it); toast('Idee gespeichert', 'ok'); }}>＋ Idee speichern</button>
    </>}>
      <input className="field !py-3" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Ideen durchsuchen" data-testid="ws-idea-search" />
      {allTags.length > 0 && <div className="flex flex-wrap gap-1">{allTags.map((t) => <button key={t} className={q === t ? 'chip-on' : 'chip'} onClick={() => setQ(q === t ? '' : t)}>#{t}</button>)}</div>}
      {shown.map((i) => <IdeaCard key={i.id} i={i} />)}
      {!shown.length && <Empty>{list.length ? 'Nichts gefunden.' : 'Noch keine Ideen. Schreib links deine erste auf.'}</Empty>}
    </Split>
  );
}

function IdeaCard({ i }: { i: Idea }) {
  const ai = useLlmRun();
  const script = ai.result ? cleanScript(ai.result.text) : '';
  return (
        <div className="panel p-3 flex flex-col gap-1.5" data-testid="ws-idea">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0"><b>{i.title}</b>{i.notes && <p className="text-sm text-slate-300 whitespace-pre-wrap">{i.notes}</p>}</div>
            <Del testid="ws-idea-del" onClick={() => deleteItem(i.id)} />
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {i.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
            <span className="flex-1" />
            {i.projectId ? <span className="text-xs text-ok">✓ Projekt angelegt</span> :
              <button className="opt !min-h-[40px] !text-xs" data-testid="ws-idea-project" onClick={async () => { const p = await createProject(i.title); await db.projects.update(p.id, { status: 'idee' }); await updateItem(i.id, { projectId: p.id }); toast(`Projekt „${i.title}“ angelegt (Status: Idee)`, 'ok'); }}>🎬 Als Projekt anlegen</button>}
            <button className="opt !min-h-[40px] !text-xs" disabled={ai.running} data-testid="ws-idea-ai" onClick={() => ai.run(scriptPrompt({ title: i.title, notes: i.notes }), 260)}>🧠 Skript mit KI</button>
          </div>
          <AiLive ai={ai} testid="ws-idea-ai-box" />
          {script && !ai.running && (
            <div className="flex gap-1.5">
              <button className="opt-on flex-1" data-testid="ws-idea-ai-apply" onClick={async () => { await updateItem(i.id, { notes: (i.notes ? i.notes + '\n\n' : '') + '— KI-Skriptentwurf —\n' + script }); ai.reset(); toast('Skript-Entwurf in die Notizen übernommen', 'ok'); }}>In Notizen übernehmen</button>
              <button className="opt" onClick={() => ai.reset()}>Verwerfen</button>
            </div>
          )}
        </div>
  );
}

// ── Aufgaben ──
function Tasks({ list, projects }: { list: Task[]; projects: import('../../types').Project[] }) {
  const [title, setTitle] = useState(''), [due, setDue] = useState(''), [pid, setPid] = useState(''), [showDone, setShowDone] = useState(false);
  const open = list.filter((t) => !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.createdAt - b.createdAt);
  const done = list.filter((t) => t.done).sort((a, b) => b.createdAt - a.createdAt);
  const pname = (id?: string) => projects.find((p) => p.id === id)?.name;
  const row = (t: Task) => {
    const d = t.due != null ? deadlines([t])[0]?.days : undefined;
    return (
      <div key={t.id} className="panel p-2 flex items-center gap-2" data-testid="ws-task" data-done={t.done ? '1' : '0'}>
        <button className={`w-11 h-11 rounded-xl border-2 shrink-0 text-lg ${t.done ? 'bg-ok border-ok text-ink-950' : 'border-ink-500'}`} aria-label={t.done ? 'Wieder öffnen' : 'Erledigt'} data-testid="ws-task-done" onClick={() => updateItem(t.id, { done: !t.done })}>{t.done ? '✓' : ''}</button>
        <div className="flex-1 min-w-0">
          <div className={`text-sm ${t.done ? 'line-through text-slate-500' : ''}`}>{t.title}</div>
          <div className="text-[11px] text-slate-500 flex gap-2 flex-wrap">
            {t.due != null && <span className={!t.done && d! < 0 ? 'text-hot font-semibold' : !t.done && d! <= 1 ? 'text-warn' : ''}>📅 {fmtDate(t.due)}{!t.done && ` · ${daysLabel(d!)}`}</span>}
            {pname(t.projectId) && <span>🎬 {pname(t.projectId)}</span>}
          </div>
        </div>
        <Del testid="ws-task-del" onClick={() => deleteItem(t.id)} />
      </div>
    );
  };
  return (
    <Split form={<>
      <b>Neue Aufgabe</b>
      <Field label="Was ist zu tun?"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Voice-over aufnehmen" data-testid="ws-task-title" /></Field>
      <Field label="Bis wann? (optional)"><input type="date" className="field" value={due} onChange={(e) => setDue(e.target.value)} data-testid="ws-task-due" /></Field>
      <Field label="Zu Projekt (optional)">
        <select className="field" value={pid} onChange={(e) => setPid(e.target.value)} data-testid="ws-task-project">
          <option value="">–</option>{projects.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <button className="btn-primary !py-3" disabled={!title.trim()} data-testid="ws-task-add" onClick={async () => { const it = { kind: 'task' as const, title: title.trim(), done: false, due: fromDateInput(due), projectId: pid || undefined }; setTitle(''); setDue(''); await addItem<Task>(it); }}>＋ Aufgabe hinzufügen</button>
    </>}>
      <div className="flex gap-1.5">
        <button className={!showDone ? 'opt-on' : 'opt'} onClick={() => setShowDone(false)}>Offen ({open.length})</button>
        <button className={showDone ? 'opt-on' : 'opt'} onClick={() => setShowDone(true)} data-testid="ws-task-tab-done">Erledigt ({done.length})</button>
      </div>
      {(showDone ? done : open).map(row)}
      {!(showDone ? done : open).length && <Empty>{showDone ? 'Noch nichts erledigt.' : 'Keine offenen Aufgaben.'}</Empty>}
    </Split>
  );
}

// ── Fristen ──
function Deadlines({ list, onGo }: { list: ReturnType<typeof deadlines>; onGo: (t: Tab) => void }) {
  const icon = { task: '✅', coop: '🤝', money: '💶' } as const;
  const go = { task: 'aufgaben', coop: 'koop', money: 'geld' } as const;
  return (
    <div className="flex flex-col gap-2 max-w-3xl">
      <p className="text-sm text-slate-400">Alle offenen Termine an einem Ort: Aufgaben mit Datum, Abgaben aus Kooperationen und Zahlungsziele noch nicht erhaltener Einnahmen.</p>
      {list.map((d) => (
        <button key={d.kind + d.id} className={`panel p-3 flex items-center gap-3 text-left ${d.days < 0 ? '!border-hot/70 bg-hot/10' : d.days <= 3 ? '!border-warn/60' : ''}`} data-testid="ws-deadline" data-days={d.days} onClick={() => onGo(go[d.kind])}>
          <span className="text-xl">{icon[d.kind]}</span>
          <span className="flex-1 min-w-0 truncate">{d.label}</span>
          <span className="text-xs text-right shrink-0"><b className={d.days < 0 ? 'text-hot' : d.days <= 3 ? 'text-warn' : ''}>{daysLabel(d.days)}</b><br /><span className="text-slate-500">{fmtDate(d.at)}</span></span>
        </button>
      ))}
      {!list.length && <Empty>Keine offenen Fristen. 🎉</Empty>}
    </div>
  );
}

// ── Einnahmenbuch ──
function MoneyBook({ list, coops }: { list: Money[]; coops: Coop[] }) {
  const years = [...new Set([new Date().getFullYear(), ...list.map((m) => new Date(m.date).getFullYear())])].sort((a, b) => b - a);
  const [year, setYear] = useState<number | 'all'>(new Date().getFullYear());
  const [filter, setFilter] = useState<MoneyStatus | 'all'>('all');
  const [date, setDate] = useState(toDateInput(Date.now())), [partner, setPartner] = useState(''), [note, setNote] = useState(''), [amount, setAmount] = useState('');
  const [status, setStatus] = useState<MoneyStatus>('bestaetigt'), [due, setDue] = useState(''), [coopId, setCoopId] = useState('');
  const [csvDefault, setCsvDefault] = useState<MoneyStatus>('erhalten');
  const [report, setReport] = useState<string[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inY = list.filter((m) => year === 'all' || inYear(m.date, year));
  const sums = moneySums(inY);
  const shown = inY.filter((m) => filter === 'all' || m.status === filter).sort((a, b) => b.date - a.date);
  const cents = parseAmount(amount);
  const tile = (k: keyof typeof sums, label: string, cls = '') => (
    <div className={`panel p-3 ${cls}`} data-testid={`ws-sum-${k}`} data-cents={sums[k]}><div className="label">{label}</div><div className="text-xl font-bold tabular-nums">{fmtEuro(sums[k] as number)}</div></div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 flex-wrap">
        <select className="field !w-auto !py-2.5" value={year} onChange={(e) => setYear(e.target.value === 'all' ? 'all' : +e.target.value)} data-testid="ws-year">
          {years.map((y) => <option key={y} value={y}>{y}</option>)}<option value="all">Alle Jahre</option>
        </select>
        <span className="text-xs text-slate-500 flex-1">Nur was du selbst einträgst oder importierst. Keine geschätzten Plattform-Werte, keine Steuerberatung.</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {tile('geschaetzt', 'Geschätzt')}{tile('bestaetigt', 'Bestätigt')}{tile('erhalten', 'Erhalten', '!border-ok/50')}{tile('offen', 'Noch offen')}{tile('ueberfaellig', 'Überfällig', sums.ueberfaellig ? '!border-hot/70' : '')}
      </div>
      <Split form={<>
        <b>Neuer Eintrag</b>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Datum"><input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} data-testid="ws-m-date" /></Field>
          <Field label="Betrag (€)"><input className="field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="250,00" data-testid="ws-m-amount" /></Field>
        </div>
        <Field label="Von wem (Partner, Plattform)"><input className="field" value={partner} onChange={(e) => setPartner(e.target.value)} placeholder="z. B. Reederei X, TikTok Creator Rewards" data-testid="ws-m-partner" /></Field>
        <Field label="Wofür"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. 2 Reels + 3 Storys" data-testid="ws-m-note" /></Field>
        <div className="flex flex-col gap-1"><span className="label">Stand</span>
          <div className="flex gap-1">{MONEY_STATUS.map((s) => <button key={s.id} className={`${status === s.id ? 'opt-on' : 'opt'} flex-1`} onClick={() => setStatus(s.id)} data-testid={`ws-m-status-${s.id}`}>{s.label}</button>)}</div>
        </div>
        {status !== 'erhalten' && <Field label="Zahlungsziel (optional)"><input type="date" className="field" value={due} onChange={(e) => setDue(e.target.value)} data-testid="ws-m-due" /></Field>}
        {coops.length > 0 && <Field label="Zu Kooperation (optional)">
          <select className="field" value={coopId} onChange={(e) => setCoopId(e.target.value)} data-testid="ws-m-coop"><option value="">–</option>{coops.map((c) => <option key={c.id} value={c.id}>{c.partner}</option>)}</select>
        </Field>}
        {amount && cents == null && <span className="text-xs text-hot">Betrag nicht lesbar – z. B. „250“ oder „1.250,50“.</span>}
        <button className="btn-primary !py-3" disabled={cents == null || !fromDateInput(date)} data-testid="ws-m-add" onClick={async () => {
          const it = { kind: 'money' as const, date: fromDateInput(date)!, cents: cents!, partner: partner.trim(), note: note.trim(), status, due: status !== 'erhalten' ? fromDateInput(due) : undefined, coopId: coopId || undefined };
          setAmount(''); setNote(''); setDue('');
          await addItem<Money>(it); toast('Eintrag gespeichert', 'ok');
        }}>＋ Eintragen</button>
        <div className="border-t border-ink-700 pt-2 mt-1 flex flex-col gap-1.5">
          <b className="text-sm">CSV-Datei importieren</b>
          <p className="text-[11px] text-slate-500">Eigene Liste, Bank-Export oder Rechnungsprogramm. Nötig sind die Spalten „Datum“ und „Betrag“. Erkannt werden außerdem Partner, Beschreibung bzw. Verwendungszweck, Status und Fällig. Ausgaben, Doppelte und unlesbare Zeilen werden übersprungen.</p>
          <span className="text-[11px] text-slate-400">Stand, wenn die Datei keinen angibt:</span>
          <div className="flex gap-1">{MONEY_STATUS.map((s) => <button key={s.id} className={`${csvDefault === s.id ? 'opt-on' : 'opt'} flex-1 !min-h-[38px] !text-xs`} onClick={() => setCsvDefault(s.id)} data-testid={`ws-csv-default-${s.id}`}>{s.label}</button>)}</div>
          <div className="flex gap-1.5">
            <button className="opt flex-1" onClick={() => fileRef.current?.click()} data-testid="ws-csv-import">⤒ CSV importieren</button>
            <button className="opt flex-1" disabled={!list.length} data-testid="ws-csv-export" onClick={() => shareOrDownload(new File([moneyToCsv(year === 'all' ? list : inY)], `Einnahmen-${year === 'all' ? 'alle' : year}.csv`, { type: 'text/csv' }))}>⤓ CSV exportieren</button>
          </div>
          <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" hidden data-testid="ws-csv-input" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            const r = await importMoneyFile(f, csvDefault);
            setReport([`${r.added} importiert${r.dup ? `, ${r.dup} doppelt` : ''}`, ...r.skipped.slice(0, 8).map((s) => `Zeile ${s.line}: ${s.reason}`), ...(r.skipped.length > 8 ? [`… und ${r.skipped.length - 8} weitere`] : [])]);
          }} />
          {report && <div className="text-[11px] bg-ink-950 rounded-lg p-2 flex flex-col" data-testid="ws-csv-report">{report.map((l, i) => <span key={i}>{l}</span>)}</div>}
        </div>
      </>}>
        <div className="flex gap-1 flex-wrap">
          <button className={filter === 'all' ? 'opt-on' : 'opt'} onClick={() => setFilter('all')}>Alle ({inY.length})</button>
          {MONEY_STATUS.map((s) => <button key={s.id} className={filter === s.id ? 'opt-on' : 'opt'} onClick={() => setFilter(s.id)} data-testid={`ws-m-filter-${s.id}`}>{s.label}</button>)}
        </div>
        {shown.map((m) => {
          const over = m.status !== 'erhalten' && m.due != null && deadlines([m])[0]?.days < 0;
          return (
            <div key={m.id} className={`panel p-2 flex items-center gap-2 ${over ? '!border-hot/70' : ''}`} data-testid="ws-money">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate">{m.partner || '–'} <span className="font-normal text-slate-400">{m.note}</span></div>
                <div className="text-[11px] text-slate-500">{fmtDate(m.date)}{m.due != null && m.status !== 'erhalten' && <span className={over ? 'text-hot font-semibold' : ''}> · fällig {fmtDate(m.due)}</span>}{m.coopId && ' · 🤝'}</div>
              </div>
              <b className="tabular-nums text-right">{fmtEuro(m.cents)}</b>
              <select className="field !w-auto !py-2" value={m.status} onChange={(e) => updateItem(m.id, { status: e.target.value as MoneyStatus })} data-testid="ws-money-status" aria-label="Stand">
                {MONEY_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <Del testid="ws-money-del" onClick={() => deleteItem(m.id)} />
            </div>
          );
        })}
        {!shown.length && <Empty>Keine Einträge{year !== 'all' ? ` in ${year}` : ''}.</Empty>}
      </Split>
    </div>
  );
}

// ── Kooperationen ──
function Coops({ list, money }: { list: Coop[]; money: Money[] }) {
  const [partner, setPartner] = useState(''), [deliv, setDeliv] = useState(''), [fee, setFee] = useState(''), [deadline, setDeadline] = useState(''), [contact, setContact] = useState(''), [notes, setNotes] = useState('');
  const feeC = fee ? parseAmount(fee) : undefined;
  const order = COOP_STATUS.map((s) => s.id);
  const shown = [...list].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (a.deadline ?? Infinity) - (b.deadline ?? Infinity));
  return (
    <Split form={<>
      <b>Neue Kooperation</b>
      <Field label="Partner / Marke"><input className="field" value={partner} onChange={(e) => setPartner(e.target.value)} data-testid="ws-c-partner" /></Field>
      <Field label="Leistung"><textarea className="field min-h-[70px]" value={deliv} onChange={(e) => setDeliv(e.target.value)} placeholder="z. B. 1 Reel, 3 Storys, Link in Bio 7 Tage" data-testid="ws-c-deliv" /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Honorar (€)"><input className="field" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} data-testid="ws-c-fee" /></Field>
        <Field label="Abgabe bis"><input type="date" className="field" value={deadline} onChange={(e) => setDeadline(e.target.value)} data-testid="ws-c-deadline" /></Field>
      </div>
      <Field label="Ansprechperson (optional)"><input className="field" value={contact} onChange={(e) => setContact(e.target.value)} data-testid="ws-c-contact" /></Field>
      <Field label="Notizen (Absprachen, Hashtags, Kennzeichnung)"><textarea className="field min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="ws-c-notes" /></Field>
      <button className="btn-primary !py-3" disabled={!partner.trim() || feeC === null} data-testid="ws-c-add" onClick={async () => {
        const it = { kind: 'coop' as const, partner: partner.trim(), deliverables: deliv.trim(), feeCents: feeC ?? undefined, deadline: fromDateInput(deadline), status: 'anfrage' as const, contact: contact.trim(), notes: notes.trim() };
        setPartner(''); setDeliv(''); setFee(''); setDeadline(''); setContact(''); setNotes('');
        await addItem<Coop>(it); toast('Kooperation gespeichert', 'ok');
      }}>＋ Kooperation anlegen</button>
      <p className="text-[11px] text-slate-500">Bezahlte Kooperationen müssen als Werbung gekennzeichnet werden („Anzeige“ oder „Werbung“). Plattformen haben dafür eigene Schalter, die easyCut nicht setzen kann.</p>
    </>}>
      {shown.map((c) => {
        const paid = money.filter((m) => m.coopId === c.id);
        const got = paid.filter((m) => m.status === 'erhalten').reduce((s, m) => s + m.cents, 0);
        const total = paid.reduce((s, m) => s + m.cents, 0);
        const d = c.deadline != null ? deadlines([c])[0]?.days : undefined;
        return (
          <div key={c.id} className={`panel p-3 flex flex-col gap-1.5 ${c.status === 'abgesagt' ? 'opacity-60' : ''}`} data-testid="ws-coop">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <b>{c.partner}</b>{c.contact && <span className="text-xs text-slate-400"> · {c.contact}</span>}
                {c.deliverables && <p className="text-sm text-slate-300 whitespace-pre-wrap">{c.deliverables}</p>}
                {c.notes && <p className="text-xs text-slate-500 whitespace-pre-wrap">{c.notes}</p>}
              </div>
              <select className="field !w-auto !py-2" value={c.status} onChange={(e) => updateItem(c.id, { status: e.target.value as CoopStatus })} data-testid="ws-coop-status" aria-label="Stand">
                {COOP_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <Del testid="ws-coop-del" onClick={() => deleteItem(c.id)} />
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
              {c.feeCents != null && <span>Honorar <b className="text-slate-200">{fmtEuro(c.feeCents)}</b></span>}
              {c.deadline != null && <span className={d != null && d < 0 && (c.status === 'anfrage' || c.status === 'zugesagt') ? 'text-hot font-semibold' : ''}>Abgabe {fmtDate(c.deadline)}{d != null && (c.status === 'anfrage' || c.status === 'zugesagt') && ` · ${daysLabel(d)}`}</span>}
              <span data-testid="ws-coop-paid">Erhalten {fmtEuro(got)}{total !== got && ` von ${fmtEuro(total)} eingetragen`}</span>
              <span className="flex-1" />
              {c.feeCents != null && !paid.length && <button className="opt !min-h-[40px] !text-xs" data-testid="ws-coop-pay" onClick={async () => {
                await addItem<Money>({ kind: 'money', date: fromDateInput(toDateInput(Date.now()))!, cents: c.feeCents!, partner: c.partner, note: c.deliverables.split('\n')[0].slice(0, 120), status: 'bestaetigt', due: c.deadline != null ? c.deadline + 30 * 86400000 : undefined, coopId: c.id });
                toast('Honorar als „Bestätigt“ ins Einnahmenbuch eingetragen (Zahlungsziel 30 Tage nach Abgabe)', 'ok');
              }}>💶 Honorar ins Einnahmenbuch</button>}
            </div>
          </div>
        );
      })}
      {!shown.length && <Empty>Noch keine Kooperationen.</Empty>}
    </Split>
  );
}
