// Creator-Workspace: Ideen, Aufgaben, Einnahmenbuch, Kooperationen – reine Logik (ohne Datenbank)

export type MoneyStatus = 'geschaetzt' | 'bestaetigt' | 'erhalten';
export type CoopStatus = 'anfrage' | 'zugesagt' | 'geliefert' | 'abgeschlossen' | 'abgesagt';

interface Base { id: string; createdAt: number }
export interface Idea extends Base { kind: 'idea'; title: string; notes: string; tags: string[]; projectId?: string }
export interface Task extends Base { kind: 'task'; title: string; due?: number; done: boolean; projectId?: string; coopId?: string }
export interface Money extends Base { kind: 'money'; date: number; partner: string; note: string; cents: number; status: MoneyStatus; due?: number; coopId?: string }
export interface Coop extends Base { kind: 'coop'; partner: string; deliverables: string; feeCents?: number; deadline?: number; status: CoopStatus; contact: string; notes: string }
export type WorkItem = Idea | Task | Money | Coop;

export const MONEY_STATUS: { id: MoneyStatus; label: string; color: string }[] = [
  { id: 'geschaetzt', label: 'Geschätzt', color: '#94a3b8' },
  { id: 'bestaetigt', label: 'Bestätigt', color: '#f59e0b' },
  { id: 'erhalten', label: 'Erhalten', color: '#34d399' },
];
export const COOP_STATUS: { id: CoopStatus; label: string }[] = [
  { id: 'anfrage', label: 'Anfrage' }, { id: 'zugesagt', label: 'Zugesagt' }, { id: 'geliefert', label: 'Geliefert' },
  { id: 'abgeschlossen', label: 'Abgeschlossen' }, { id: 'abgesagt', label: 'Abgesagt' },
];

// ── Beträge & Daten ──
export const fmtEuro = (cents: number) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

/** „1.234,56 €“, „1234.56“, „-12,5“, „1,234.56“ → Cent. null, wenn keine Zahl. */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[€\s ]|EUR/gi, '').trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); // deutsch: 1.234,56
  else if (ld > lc && lc >= 0) s = s.replace(/,/g, ''); // englisch: 1,234.56
  else if (ld >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.234 (Tausender)
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return neg ? -c : c;
}

/** „31.12.2026“, „31.12.26“, „2026-12-31“ → Mitternacht (lokal) in ms; null, wenn ungültig */
export function parseDate(raw: string): number | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
  if (r) { d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000; }
  else if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else return null;
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t.getTime() : null;
}
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
/** für <input type="date"> */
export const toDateInput = (t?: number) => { if (!t) return ''; const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fromDateInput = (s: string) => (s ? parseDate(s) ?? undefined : undefined);
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const daysUntil = (t: number, now = Date.now()) => Math.round((startOfDay(t) - startOfDay(now)) / 86400000);

// ── CSV ──
/** CSV mit automatisch erkanntem Trennzeichen (; , Tab) und Anführungszeichen */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
const COLS: Record<'date' | 'partner' | 'amount' | 'status' | 'note' | 'due', string[]> = {
  date: ['datum', 'date', 'buchungstag', 'buchungsdatum', 'valuta', 'rechnungsdatum'],
  partner: ['partner', 'kunde', 'auftraggeber', 'firma', 'marke', 'brand', 'von', 'name', 'zahlungspflichtiger', 'beguenstigterzahlungspflichtiger', 'empfaenger', 'payer', 'client'],
  amount: ['betrag', 'amount', 'summe', 'honorar', 'netto', 'brutto', 'umsatz', 'betrageur', 'wert'],
  status: ['status', 'stand', 'zustand'],
  note: ['beschreibung', 'notiz', 'verwendungszweck', 'description', 'zweck', 'text', 'projekt', 'leistung'],
  due: ['faellig', 'faelligkeit', 'faelligam', 'frist', 'due', 'zahlungsziel'],
};
export function moneyStatusFrom(raw: string): MoneyStatus | null {
  const s = norm(raw);
  if (!s) return null;
  if (/^(erhalten|bezahlt|eingegangen|paid|received|gezahlt|ja)/.test(s)) return 'erhalten';
  if (/^(bestaetigt|zugesagt|confirmed|offen|rechnunggestellt|invoiced|faellig)/.test(s)) return 'bestaetigt';
  if (/^(geschaetzt|schaetzung|estimated|estimate|geplant|erwartet)/.test(s)) return 'geschaetzt';
  return null;
}

export interface CsvImport { rows: Omit<Money, 'id' | 'createdAt' | 'kind'>[]; skipped: { line: number; reason: string }[]; columns: Partial<Record<keyof typeof COLS, string>> }

/** Einnahmen aus einer CSV-Datei (eigene Liste, Bank-Export, Rechnungsprogramm). Nichts wird erfunden: Zeilen ohne gültiges Datum oder Betrag werden übersprungen und gemeldet. */
export function importMoneyCsv(text: string, defaultStatus: MoneyStatus, onlyIncome = true): CsvImport {
  const all = parseCsv(text);
  const out: CsvImport = { rows: [], skipped: [], columns: {} };
  if (all.length < 2) { out.skipped.push({ line: 1, reason: 'Keine Datenzeilen gefunden' }); return out; }
  const head = all[0].map(norm);
  const idx = {} as Record<keyof typeof COLS, number>;
  for (const k of Object.keys(COLS) as (keyof typeof COLS)[]) {
    let i = head.findIndex((h) => COLS[k].includes(h));
    if (i < 0) i = head.findIndex((h) => COLS[k].some((n) => n.length > 3 && h.startsWith(n)));
    idx[k] = i;
    if (i >= 0) out.columns[k] = all[0][i].trim();
  }
  if (idx.date < 0 || idx.amount < 0) {
    out.skipped.push({ line: 1, reason: 'Spalten „Datum“ und „Betrag“ nicht gefunden' });
    return out;
  }
  for (let r = 1; r < all.length; r++) {
    const row = all[r];
    const get = (k: keyof typeof COLS) => (idx[k] >= 0 ? (row[idx[k]] ?? '').trim() : '');
    const date = parseDate(get('date'));
    const cents = parseAmount(get('amount'));
    if (date == null) { out.skipped.push({ line: r + 1, reason: `ungültiges Datum „${get('date')}“` }); continue; }
    if (cents == null) { out.skipped.push({ line: r + 1, reason: `ungültiger Betrag „${get('amount')}“` }); continue; }
    if (onlyIncome && cents <= 0) { out.skipped.push({ line: r + 1, reason: 'Ausgabe oder 0 € (nur Einnahmen)' }); continue; }
    const st = moneyStatusFrom(get('status')) ?? defaultStatus;
    const due = parseDate(get('due')) ?? undefined;
    out.rows.push({ date, cents, status: st, partner: get('partner').slice(0, 120), note: get('note').slice(0, 300), ...(due ? { due } : {}) });
  }
  return out;
}

const csvCell = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** Export für Excel/Numbers (deutsch: Semikolon, Komma als Dezimaltrenner) */
export function moneyToCsv(list: Money[]): string {
  const lines = ['Datum;Partner;Beschreibung;Betrag;Status;Fällig'];
  for (const m of [...list].sort((a, b) => a.date - b.date)) {
    lines.push([fmtDate(m.date), m.partner, m.note, (m.cents / 100).toFixed(2).replace('.', ','), MONEY_STATUS.find((s) => s.id === m.status)!.label, m.due ? fmtDate(m.due) : ''].map(csvCell).join(';'));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Doppelte beim Import erkennen (gleiches Datum, Betrag, Partner) */
export const moneyKey = (m: Pick<Money, 'date' | 'cents' | 'partner'>) => `${m.date}|${m.cents}|${m.partner.toLowerCase()}`;

// ── Auswertung ──
export interface MoneySums { geschaetzt: number; bestaetigt: number; erhalten: number; offen: number; ueberfaellig: number; count: number }
export function moneySums(list: Money[], now = Date.now()): MoneySums {
  const s: MoneySums = { geschaetzt: 0, bestaetigt: 0, erhalten: 0, offen: 0, ueberfaellig: 0, count: list.length };
  for (const m of list) {
    s[m.status] += m.cents;
    if (m.status !== 'erhalten') { s.offen += m.cents; if (m.due != null && daysUntil(m.due, now) < 0) s.ueberfaellig += m.cents; }
  }
  return s;
}
export const inYear = (t: number, y: number) => new Date(t).getFullYear() === y;

export interface Deadline { id: string; kind: 'task' | 'coop' | 'money'; label: string; at: number; days: number }
/** Alle offenen Fristen: Aufgaben, Abgaben von Kooperationen, Zahlungsziele */
export function deadlines(items: WorkItem[], now = Date.now()): Deadline[] {
  const out: Deadline[] = [];
  for (const it of items) {
    if (it.kind === 'task' && !it.done && it.due != null) out.push({ id: it.id, kind: 'task', label: it.title, at: it.due, days: daysUntil(it.due, now) });
    if (it.kind === 'coop' && it.deadline != null && (it.status === 'anfrage' || it.status === 'zugesagt')) out.push({ id: it.id, kind: 'coop', label: `Abgabe: ${it.partner}`, at: it.deadline, days: daysUntil(it.deadline, now) });
    if (it.kind === 'money' && it.status !== 'erhalten' && it.due != null) out.push({ id: it.id, kind: 'money', label: `Zahlung: ${it.partner || it.note || fmtEuro(it.cents)} (${fmtEuro(it.cents)})`, at: it.due, days: daysUntil(it.due, now) });
  }
  return out.sort((a, b) => a.at - b.at);
}
export const daysLabel = (d: number) => (d < 0 ? `${-d} ${d === -1 ? 'Tag' : 'Tage'} überfällig` : d === 0 ? 'heute' : d === 1 ? 'morgen' : `in ${d} Tagen`);

export const parseTagList = (s: string) => [...new Set(s.split(/[,#\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
