// Statistik per Import (C2): eigene Export-Dateien einlesen, zuordnen, auswerten – reine Logik
import { parseCsv } from '../workspace/workspaceCore';

export type Platform = 'tiktok' | 'instagram' | 'youtube' | 'andere';
// Farben: feste Reihenfolge der geprüften Kategorie-Palette (Dark-Mode-Stufen), Plattform behält ihre Farbe
export const PLATFORMS: { id: Platform; label: string; color: string }[] = [
  { id: 'tiktok', label: 'TikTok', color: '#338ced' },
  { id: 'instagram', label: 'Instagram', color: '#e76624' },
  { id: 'youtube', label: 'YouTube', color: '#00a888' },
  { id: 'andere', label: 'Andere', color: '#d28e05' },
];

export interface StatRow { id: string; platform: Platform; kind: 'day' | 'post'; date?: number; title?: string; link?: string; metrics: Record<string, number>; importId: string }
export interface StatImport { id: string; name: string; platform: Platform; kind: 'day' | 'post'; at: number; rows: number; metrics: string[] }

// ── Kennzahlen ──
export const METRICS: { key: string; label: string; agg: 'sum' | 'last'; names: string[] }[] = [
  { key: 'views', label: 'Aufrufe', agg: 'sum', names: ['views', 'videoviews', 'videoaufrufe', 'aufrufe', 'wiedergaben', 'plays', 'videoplays', 'ansichten', 'aufrufevideo'] },
  { key: 'reach', label: 'Reichweite', agg: 'sum', names: ['reach', 'reichweite', 'accountsreached', 'erreichtekonten', 'erreichtepersonen'] },
  { key: 'impressions', label: 'Impressionen', agg: 'sum', names: ['impressions', 'impressionen', 'impressionsthumbnail'] },
  { key: 'likes', label: 'Likes', agg: 'sum', names: ['likes', 'gefaelltmir', 'magich', 'gefaelltmirangaben', 'reactions'] },
  { key: 'comments', label: 'Kommentare', agg: 'sum', names: ['comments', 'kommentare', 'commentsadded', 'hinzugefuegtekommentare'] },
  { key: 'shares', label: 'Geteilt', agg: 'sum', names: ['shares', 'geteilt', 'malgeteilt', 'teilen', 'anzahlgeteilt'] },
  { key: 'saves', label: 'Gespeichert', agg: 'sum', names: ['saves', 'gespeichert', 'saved', 'favorites', 'favoriten'] },
  { key: 'followers', label: 'Neue Follower', agg: 'sum', names: ['followers', 'follower', 'newfollowers', 'neuefollower', 'follows', 'followergained', 'nettofollower', 'netfollowers'] },
  { key: 'followersTotal', label: 'Follower gesamt', agg: 'last', names: ['totalfollowers', 'followergesamt', 'followerinsgesamt', 'followerstotal', 'follower insgesamt'] },
  { key: 'subscribers', label: 'Neue Abonnenten', agg: 'sum', names: ['subscribers', 'abonnenten', 'subscribersgained', 'gewonneneabonnenten', 'nettoabonnenten'] },
  { key: 'profileViews', label: 'Profilaufrufe', agg: 'sum', names: ['profileviews', 'profilaufrufe', 'profilbesuche', 'profilevisits'] },
  { key: 'watchHours', label: 'Wiedergabezeit (h)', agg: 'sum', names: ['watchtimehours', 'wiedergabezeitstunden', 'watchtime', 'wiedergabezeit'] },
];
export const metricLabel = (k: string) => METRICS.find((m) => m.key === k)?.label ?? k.replace(/^x:/, '');
export const metricAgg = (k: string) => METRICS.find((m) => m.key === k)?.agg ?? (/gesamt|total|insgesamt/i.test(k) ? 'last' : 'sum');

export const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/\(.*?\)/g, (m) => m.replace(/[()]/g, '')).replace(/[^a-z0-9]/g, '');
export function guessMetric(header: string): string {
  const n = norm(header);
  if (!n) return '';
  if (/gesamt|total|insgesamt/.test(n) && /follower|abonnent|subscriber/.test(n)) return /follower/.test(n) ? 'followersTotal' : 'x:' + header.trim();
  const m = METRICS.find((x) => x.names.map(norm).includes(n)) ?? METRICS.find((x) => x.names.map(norm).some((nm) => nm.length > 4 && n.startsWith(nm)));
  return m ? m.key : 'x:' + header.trim();
}
const DATE_NAMES = ['date', 'datum', 'day', 'tag', 'publishtime', 'postedon', 'veroeffentlicht', 'veroeffentlichungsdatum', 'videopublishtime', 'publishdate', 'zeit', 'time', 'createtime'];
const TITLE_NAMES = ['title', 'titel', 'videotitle', 'videotitel', 'description', 'beschreibung', 'caption', 'content', 'inhalt', 'post', 'beitrag', 'video', 'name'];
const LINK_NAMES = ['link', 'url', 'permalink', 'videolink', 'beitragslink', 'id', 'videoid', 'postid', 'content', 'inhalt'];

// ── Datum ──
const MONTHS: Record<string, number> = { jan: 1, januar: 1, january: 1, feb: 2, februar: 2, february: 2, mar: 3, maer: 3, maerz: 3, march: 3, mrz: 3, apr: 4, april: 4, mai: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, november: 11, dez: 12, dec: 12, dezember: 12, december: 12 };
const mk = (y: number, m: number, d: number) => { const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t.getTime() : null; };
/**
 * Erkennt „2026-11-08“, „08.11.2026“, „11/08/2026“ (US), „Nov 8, 2026“, „8. November 2026“, „November 8“ (ohne Jahr),
 * Uhrzeiten werden ignoriert, Excel-Seriennummern (z. B. 46334) aus XLSX-Datumszellen.
 * Ohne Jahr: das letzte Vorkommen vor bzw. am Stichtag (`ref`).
 */
export function parseAnyDate(raw: string, ref = Date.now()): number | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  let r: RegExpExecArray | null;
  if (/^\d{5}(\.\d+)?$/.test(s)) { const n = Math.floor(+s); if (n > 20000 && n < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return mk(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); } }
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return mk(+r[1], +r[2], +r[3]);
  if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(s))) return mk(+r[3] < 100 ? 2000 + +r[3] : +r[3], +r[2], +r[1]);
  if ((r = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s))) return mk(+r[3] < 100 ? 2000 + +r[3] : +r[3], +r[1], +r[2]); // US-Format M/T/J
  const low = s.toLowerCase().replace(/ä/g, 'ae').replace(/,/g, ' ').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  let m: number | undefined, d: number | undefined, y: number | undefined;
  if ((r = /^([a-z]+) (\d{1,2})(?: (\d{4}))?/.exec(low)) && MONTHS[r[1]]) { m = MONTHS[r[1]]; d = +r[2]; y = r[3] ? +r[3] : undefined; }
  else if ((r = /^(\d{1,2}) ([a-z]+)(?: (\d{4}))?/.exec(low)) && MONTHS[r[2]]) { m = MONTHS[r[2]]; d = +r[1]; y = r[3] ? +r[3] : undefined; }
  else return null;
  if (y) return mk(y, m, d);
  const refD = new Date(ref);
  let yy = refD.getFullYear();
  let t = mk(yy, m, d);
  if (t != null && t > ref) t = mk(--yy, m, d);
  return t;
}

/** Zahlen wie „1.234“, „1,234“ (Tausender), „12,5 %“, „1.2K“, „3,4 Mio.“ */
export function parseNumber(raw: string): number | null {
  let s = raw.trim().replace(/%$/, '').replace(/[\s\u00a0']/g, '');
  if (!s || s === '-' || s === '–') return null;
  let mult = 1;
  const k = /^([-\d.,]+)(k|tsd\.?|m|mio\.?)$/i.exec(s);
  if (k) { s = k[1]; mult = /^k|^tsd/i.test(k[2]) ? 1e3 : 1e6; }
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  if (/^\d{1,3}([.,]\d{3})+$/.test(s) && !(mult > 1)) s = s.replace(/[.,]/g, ''); // nur Tausendertrenner (Zähler sind ganze Zahlen)
  else {
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > ld) s = s.replace(/\./g, '').replace(',', '.');
    else if (lc >= 0) s = s.replace(/,/g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = parseFloat(s) * mult;
  return neg ? -v : v;
}

// ── Tabelle analysieren ──
export interface Mapping { platform: Platform; kind: 'day' | 'post'; dateCol: number; titleCol: number; linkCol: number; metrics: { col: number; key: string; on: boolean }[]; headerRow: number }

export function guessPlatform(fileName: string, headers: string[]): Platform {
  const f = (fileName + ' ' + headers.join(' ')).toLowerCase();
  if (/tiktok/.test(f)) return 'tiktok';
  if (/instagram|insta|reel|meta/.test(f)) return 'instagram';
  if (/youtube|yt|abonnenten|subscribers|wiedergabezeit|watch time|impressions click/.test(f)) return 'youtube';
  return 'andere';
}

/** Kopfzeile finden (erste Zeile mit mind. 2 Textzellen, nach der Zahlen folgen) und Spalten vorschlagen */
export function guessMapping(rows: string[][], fileName = ''): Mapping {
  let headerRow = 0;
  for (let i = 0; i < Math.min(rows.length - 1, 10); i++) {
    const textCells = rows[i].filter((c) => c.trim() && parseNumber(c) == null).length;
    const nextNums = (rows[i + 1] ?? []).filter((c) => parseNumber(c) != null).length;
    if (textCells >= 2 && nextNums >= 1) { headerRow = i; break; }
  }
  const head = rows[headerRow] ?? [];
  const n = head.map(norm);
  const data = rows.slice(headerRow + 1, headerRow + 31);
  const find = (names: string[], skip: number[] = []) => {
    // Namen in Rangfolge: „Videotitel“ schlägt „Inhalt“
    for (const nm of names) { const i = n.findIndex((h, j) => !skip.includes(j) && h === nm); if (i >= 0) return i; }
    for (const nm of names) { const i = n.findIndex((h, j) => !skip.includes(j) && nm.length > 3 && h.includes(nm)); if (i >= 0) return i; }
    return -1;
  };
  let dateCol = find(DATE_NAMES);
  if (dateCol < 0) dateCol = head.findIndex((_, j) => data.length > 0 && data.filter((r) => parseAnyDate(r[j] ?? '') != null).length >= data.length * 0.8);
  const textCol = (j: number) => data.filter((r) => (r[j] ?? '').trim() && parseNumber(r[j]) == null && parseAnyDate(r[j]) == null).length >= data.length * 0.6;
  let titleCol = find(TITLE_NAMES, [dateCol]);
  if (titleCol >= 0 && !textCol(titleCol)) titleCol = -1;
  let linkCol = find(LINK_NAMES, [dateCol, titleCol]);
  if (linkCol >= 0 && !data.some((r) => /^https?:\/\/|^\d{6,}$|^[\w-]{11}$/.test((r[linkCol] ?? '').trim()))) linkCol = -1;
  const metrics = head.map((h, j) => ({ col: j, key: guessMetric(h), on: false }))
    .filter((m) => m.col !== dateCol && m.col !== titleCol && m.col !== linkCol && h(head[m.col]) && data.filter((r) => parseNumber(r[m.col] ?? '') != null).length >= Math.max(1, data.length * 0.6));
  function h(x?: string) { return !!x && !!x.trim(); }
  const seen = new Set<string>();
  for (const m of metrics) { m.on = !seen.has(m.key); seen.add(m.key); }
  // Datum mehrfach pro Tag oder Titel vorhanden → Beiträge; sonst Tageswerte
  const dates = data.map((r) => parseAnyDate(r[dateCol] ?? '')).filter((x) => x != null);
  const kind: 'day' | 'post' = titleCol >= 0 || linkCol >= 0 || new Set(dates).size < dates.length ? 'post' : 'day';
  return { platform: guessPlatform(fileName, head), kind, dateCol, titleCol, linkCol, metrics, headerRow };
}

export interface BuildResult { rows: Omit<StatRow, 'importId'>[]; skipped: { line: number; reason: string }[] }
export function buildRows(rows: string[][], m: Mapping, ref = Date.now()): BuildResult {
  const out: BuildResult = { rows: [], skipped: [] };
  const on = m.metrics.filter((x) => x.on);
  if (!on.length) { out.skipped.push({ line: m.headerRow + 1, reason: 'Keine Kennzahl ausgewählt' }); return out; }
  if (m.kind === 'day' && m.dateCol < 0) { out.skipped.push({ line: m.headerRow + 1, reason: 'Keine Datumsspalte gewählt' }); return out; }
  if (m.kind === 'post' && m.titleCol < 0 && m.linkCol < 0 && m.dateCol < 0) { out.skipped.push({ line: m.headerRow + 1, reason: 'Für Beiträge Titel, Link oder Datum wählen' }); return out; }
  const byId = new Map<string, Omit<StatRow, 'importId'>>();
  for (let i = m.headerRow + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = m.dateCol >= 0 ? parseAnyDate(r[m.dateCol] ?? '', ref) ?? undefined : undefined;
    if (m.kind === 'day' && date == null) { out.skipped.push({ line: i + 1, reason: `kein Datum „${(r[m.dateCol] ?? '').slice(0, 30)}“` }); continue; }
    const metrics: Record<string, number> = {};
    for (const x of on) { const v = parseNumber(r[x.col] ?? ''); if (v != null) metrics[x.key] = v; }
    if (!Object.keys(metrics).length) { out.skipped.push({ line: i + 1, reason: 'keine Zahlen' }); continue; }
    const title = m.titleCol >= 0 ? (r[m.titleCol] ?? '').trim().slice(0, 200) : undefined;
    const link = m.linkCol >= 0 ? (r[m.linkCol] ?? '').trim().slice(0, 300) : undefined;
    const key = m.kind === 'day' ? `d|${date}` : `p|${link || `${title ?? ''}|${date ?? ''}`}`;
    if (m.kind === 'post' && key === 'p||') { out.skipped.push({ line: i + 1, reason: 'Beitrag ohne Titel/Link/Datum' }); continue; }
    const id = `${m.platform}|${key}`;
    const prev = byId.get(id);
    if (prev && m.kind === 'day') { for (const [k, v] of Object.entries(metrics)) prev.metrics[k] = metricAgg(k) === 'sum' ? (prev.metrics[k] ?? 0) + v : v; continue; }
    byId.set(id, { id, platform: m.platform, kind: m.kind, date, ...(title ? { title } : {}), ...(link ? { link } : {}), metrics });
  }
  out.rows = [...byId.values()];
  return out;
}

/** Datei (CSV oder Excel) in Tabellenblätter umwandeln */
export async function readTable(file: File): Promise<{ name: string; rows: string[][] }[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) { const { readXlsx } = await import('./xlsx'); return readXlsx(buf); }
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(buf);
  if (buf[0] === 0xff && buf[1] === 0xfe) text = new TextDecoder('utf-16le').decode(buf);
  return [{ name: file.name, rows: parseCsv(text) }];
}

// ── Auswertung ──
export const DAY = 86400000;
export const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export interface Period { from: number; to: number } // to inklusiv (Tagesbeginn)
export function periodOf(days: number | 'all', rows: StatRow[], now = Date.now()): Period {
  const to = dayStart(now);
  if (days === 'all') { const ds = rows.map((r) => r.date).filter((x): x is number => x != null); return { from: ds.length ? Math.min(...ds) : to, to: ds.length ? Math.max(to, Math.max(...ds)) : to }; }
  return { from: dayStart(to - (days - 1) * DAY), to };
}
const inP = (t: number | undefined, p: Period) => t != null && t >= p.from && t <= p.to;
export const daysIn = (p: Period) => Math.round((p.to - p.from) / DAY) + 1;

/** Tageswerte einer Kennzahl je Plattform (fehlende Tage = keine Daten, nicht 0) */
export function series(rows: StatRow[], metric: string, p: Period, platforms: Platform[]) {
  const out = new Map<Platform, Map<number, number>>();
  for (const r of rows) {
    if (r.kind !== 'day' || !platforms.includes(r.platform) || !inP(r.date, p) || r.metrics[metric] == null) continue;
    if (!out.has(r.platform)) out.set(r.platform, new Map());
    out.get(r.platform)!.set(r.date!, r.metrics[metric]);
  }
  return out;
}

export interface Total { value: number; days: number; prev?: number; prevDays: number; change?: number }
/** Summe (bzw. letzter Wert) im Zeitraum + Vergleich mit dem gleich langen Zeitraum davor – nur wenn dort mind. die Hälfte der Tage Daten hat */
export function total(rows: StatRow[], metric: string, p: Period, platform: Platform): Total | null {
  const n = daysIn(p);
  const prevP = { from: p.from - n * DAY, to: p.from - DAY };
  const pick = (pp: Period) => rows.filter((r) => r.kind === 'day' && r.platform === platform && inP(r.date, pp) && r.metrics[metric] != null).sort((a, b) => a.date! - b.date!);
  const cur = pick(p), prev = pick(prevP);
  if (!cur.length) return null;
  const agg = (l: StatRow[]) => (metricAgg(metric) === 'last' ? l[l.length - 1].metrics[metric] : l.reduce((s, r) => s + r.metrics[metric], 0));
  const t: Total = { value: agg(cur), days: cur.length, prevDays: prev.length };
  // Vergleich fair halten: bei Summen den Tagesdurchschnitt vergleichen (Lücken in den Daten verfälschen sonst das Ergebnis)
  if (prev.length >= n / 2 && cur.length >= n / 2) {
    t.prev = agg(prev);
    const a = metricAgg(metric) === 'last' ? t.value : t.value / cur.length, b = metricAgg(metric) === 'last' ? t.prev : t.prev / prev.length;
    if (b) t.change = (a - b) / Math.abs(b);
  }
  return t;
}

/** Summe einer Kennzahl über die Beiträge im Zeitraum (für Plattformen, von denen nur Beitragsdaten vorliegen) */
export function postTotal(rows: StatRow[], metric: string, p: Period, platform: Platform): { value: number; posts: number } | null {
  const l = rows.filter((r) => r.kind === 'post' && r.platform === platform && r.date != null && inP(r.date, p) && r.metrics[metric] != null);
  return l.length ? { value: l.reduce((a, r) => a + r.metrics[metric], 0), posts: l.length } : null;
}

export interface Insight { id: string; title: string; text: string; basis: string; tone: 'good' | 'bad' | 'neutral' }
const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))} %`;
const fmtN = (x: number) => x.toLocaleString('de-DE', { maximumFractionDigits: x < 10 ? 1 : 0 });
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** Regelbasierte Auswertung – jede Aussage nennt ihre Datengrundlage; zu wenig Daten → keine Aussage */
export function insights(rows: StatRow[], metric: string, p: Period, platform: Platform): Insight[] {
  const out: Insight[] = [];
  const name = metricLabel(metric);
  const pl = PLATFORMS.find((x) => x.id === platform)!.label;
  const days = rows.filter((r) => r.kind === 'day' && r.platform === platform && inP(r.date, p) && r.metrics[metric] != null).sort((a, b) => a.date! - b.date!);
  if (metricAgg(metric) === 'sum' && days.length >= 14) {
    // Trend: lineare Regression über die Tage, als Veränderung pro Woche relativ zum Mittelwert
    const xs = days.map((r) => (r.date! - days[0].date!) / DAY), ys = days.map((r) => r.metrics[metric]);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / (xs.reduce((s, x) => s + (x - mx) ** 2, 0) || 1);
    const rel = my ? (slope * 7) / my : 0;
    out.push({ id: 'trend', title: Math.abs(rel) < 0.03 ? 'Trend: gleichbleibend' : rel > 0 ? 'Trend: steigend' : 'Trend: fallend', text: `${name} bei ${pl} verändern sich im Schnitt um ${pct(rel)} pro Woche (Ø ${fmtN(my)} pro Tag).`, basis: `${days.length} Tage`, tone: Math.abs(rel) < 0.03 ? 'neutral' : rel > 0 ? 'good' : 'bad' });
    // Ausreißer-Tag
    const sd = Math.sqrt(ys.reduce((s, y) => s + (y - my) ** 2, 0) / ys.length);
    const best = days.reduce((a, b) => (b.metrics[metric] > a.metrics[metric] ? b : a));
    if (sd > 0 && best.metrics[metric] > my + 2.5 * sd) out.push({ id: 'peak', title: 'Ausreißer-Tag', text: `Am ${new Date(best.date!).toLocaleDateString('de-DE')} gab es ${fmtN(best.metrics[metric])} ${name} – ${fmtN(best.metrics[metric] / my)}× so viel wie im Schnitt. Was hast du da gepostet?`, basis: `${days.length} Tage`, tone: 'good' });
  }
  if (metricAgg(metric) === 'sum' && days.length >= 21) {
    const by: number[][] = Array.from({ length: 7 }, () => []);
    for (const r of days) by[new Date(r.date!).getDay()].push(r.metrics[metric]);
    if (by.every((l) => l.length >= 3)) {
      const avg = by.map(median); // Median: ein einzelner Ausreißer-Tag verfälscht den Wochentag nicht
      const hi = avg.indexOf(Math.max(...avg)), lo = avg.indexOf(Math.min(...avg));
      if (avg[lo] > 0 && avg[hi] / avg[lo] > 1.15) out.push({ id: 'weekday', title: `Stärkster Tag: ${WD[hi]}`, text: `${WD[hi]}s typischerweise (Median) ${fmtN(avg[hi])} ${name}, ${WD[lo]}s nur ${fmtN(avg[lo])} (${pct(avg[hi] / avg[lo] - 1)}). Das zeigt einen Zusammenhang, keine Ursache.`, basis: `${days.length} Tage, je Wochentag mind. ${Math.min(...by.map((l) => l.length))}×`, tone: 'neutral' });
    }
  }
  const posts = rows.filter((r) => r.kind === 'post' && r.platform === platform && (r.date == null || inP(r.date, p)) && r.metrics[metric] != null);
  if (posts.length >= 5) {
    const vals = posts.map((r) => r.metrics[metric]);
    const med = median(vals);
    const top = posts.filter((r) => med > 0 && r.metrics[metric] >= 2 * med).sort((a, b) => b.metrics[metric] - a.metrics[metric]);
    if (top.length) out.push({ id: 'top', title: `${top.length} Beitrag${top.length > 1 ? 'e' : ''} weit über dem Durchschnitt`, text: `${top.slice(0, 3).map((r) => `„${(r.title || r.link || '?').slice(0, 40)}“ (${fmtN(r.metrics[metric] / med)}×)`).join(', ')}. Der Median liegt bei ${fmtN(med)} ${name}.`, basis: `${posts.length} Beiträge`, tone: 'good' });
    const eng = posts.filter((r) => (r.metrics.views ?? 0) > 0 && ['likes', 'comments', 'shares', 'saves'].some((k) => r.metrics[k] != null))
      .map((r) => ['likes', 'comments', 'shares', 'saves'].reduce((s, k) => s + (r.metrics[k] ?? 0), 0) / r.metrics.views);
    if (eng.length >= 5) out.push({ id: 'eng', title: `Interaktionsrate ${(median(eng) * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % (Median)`, text: 'So viele Aufrufe führen zu Likes, Kommentaren, Teilen oder Speichern. Bestes Viertel ab ' + (([...eng].sort((a, b) => a - b)[Math.floor(eng.length * 0.75)]) * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %.', basis: `${eng.length} Beiträge mit Aufrufen`, tone: 'neutral' });
  }
  if (!out.length && (days.length || posts.length)) out.push({ id: 'none', title: 'Noch zu wenig Daten', text: 'Für eine Auswertung braucht es mindestens 14 Tageswerte (Trend), 21 Tage (Wochentage) oder 5 Beiträge.', basis: `${days.length} Tage, ${posts.length} Beiträge`, tone: 'neutral' });
  return out;
}

export const fmtMetric = (k: string, v: number) => (k === 'watchHours' ? v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 && v % 1 ? 2 : 0 }));
