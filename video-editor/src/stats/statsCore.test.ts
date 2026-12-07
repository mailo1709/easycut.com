import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseAnyDate, parseNumber, guessMapping, buildRows, guessMetric, total, insights, periodOf, DAY, dayStart, type StatRow } from './statsCore';
import { readXlsx } from './xlsx';

const D = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const REF = D(2026, 12, 7);

describe('Datum & Zahlen', () => {
  it('Datumsformate', () => {
    expect(parseAnyDate('2026-11-08', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('08.11.2026 14:00', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('11/08/2026', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('Nov 8, 2026', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('8. November 2026', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('November 8', REF)).toBe(D(2026, 11, 8));
    expect(parseAnyDate('December 20', REF)).toBe(D(2025, 12, 20)); // ohne Jahr, liegt in der Zukunft → Vorjahr
    expect(parseAnyDate('46334', REF)).toBe(D(2026, 11, 8)); // Excel-Seriennummer
    expect(parseAnyDate('Gesamt', REF)).toBeNull();
  });
  it('Zahlen', () => {
    expect(parseNumber('1.234')).toBe(1234);
    expect(parseNumber('1,234')).toBe(1234); // Tausender (englischer Export)
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('12,5 %')).toBe(12.5);
    expect(parseNumber('1.2K')).toBe(1200);
    expect(parseNumber('3,4 Mio.')).toBe(3400000);
    expect(parseNumber('-')).toBeNull();
  });
  it('Kennzahlen-Namen', () => {
    expect(guessMetric('Video Views')).toBe('views');
    expect(guessMetric('Videoaufrufe')).toBe('views');
    expect(guessMetric('Wiedergabezeit (Stunden)')).toBe('watchHours');
    expect(guessMetric('Abonnenten')).toBe('subscribers');
    expect(guessMetric('Follower gesamt')).toBe('followersTotal');
    expect(guessMetric('Klickrate')).toBe('x:Klickrate');
  });
});

describe('Zuordnung', () => {
  it('Tageswerte (TikTok-ähnlich, Datum ohne Jahr)', () => {
    const rows = [['Date', 'Video Views', 'Profile Views', 'Likes', 'Comments', 'Shares'], ['November 8', '1200', '40', '90', '5', '3'], ['November 9', '1.500', '55', '110', '7', '4'], ['Gesamt', '2700', '95', '200', '12', '7']];
    const m = guessMapping(rows, 'tiktok_overview.csv');
    expect(m).toMatchObject({ platform: 'tiktok', kind: 'day', dateCol: 0 });
    expect(m.metrics.filter((x) => x.on).map((x) => x.key)).toEqual(['views', 'profileViews', 'likes', 'comments', 'shares']);
    const r = buildRows(rows, m, REF);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[1]).toMatchObject({ id: `tiktok|d|${D(2026, 11, 9)}`, metrics: { views: 1500 } });
    expect(r.skipped).toEqual([{ line: 4, reason: 'kein Datum „Gesamt“' }]);
  });
  it('Beiträge (YouTube-ähnlich, Vorspann-Zeile)', () => {
    const rows = [['Kanal-Export'], ['Inhalt', 'Videotitel', 'Veröffentlichungszeit des Videos', 'Aufrufe', 'Wiedergabezeit (Stunden)', 'Abonnenten'], ['abc123def45', 'Kabinen-Tour', 'Nov 8, 2026', '5000', '120,5', '12'], ['xyz987uvw65', 'Buffet', 'Nov 10, 2026', '800', '9,1', '1']];
    const m = guessMapping(rows, 'Tabellendaten.csv');
    expect(m).toMatchObject({ platform: 'youtube', kind: 'post', headerRow: 1, titleCol: 1, dateCol: 2, linkCol: 0 });
    const r = buildRows(rows, m, REF);
    expect(r.rows[0]).toMatchObject({ id: 'youtube|p|abc123def45', title: 'Kabinen-Tour', date: D(2026, 11, 8), metrics: { views: 5000, watchHours: 120.5, subscribers: 12 } });
  });
});

describe('XLSX', () => {
  it('liest geteilte Texte, Inline-Texte und Zahlen', () => {
    const wb = '<workbook><sheets><sheet name="Overview" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const rels = '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>';
    const ss = '<sst><si><t>Date</t></si><si><t>Video Views</t></si><si><r><t>Lik</t></r><r><t>es</t></r></si></sst>';
    const sh = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>46334</v></c><c r="C2"><v>7</v></c><c r="B2"><v>1200</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>2026-11-09</t></is></c><c r="C3"><v>9</v></c></row></sheetData></worksheet>';
    const zip = zipSync({ 'xl/workbook.xml': strToU8(wb), 'xl/_rels/workbook.xml.rels': strToU8(rels), 'xl/sharedStrings.xml': strToU8(ss), 'xl/worksheets/sheet1.xml': strToU8(sh) });
    const s = readXlsx(zip);
    expect(s[0].name).toBe('Overview');
    expect(s[0].rows).toEqual([['Date', 'Video Views', 'Likes'], ['46334', '1200', '7'], ['2026-11-09', '', '9']]);
  });
});

describe('Auswertung', () => {
  const now = D(2026, 12, 7);
  const days = (n: number, f: (i: number, t: number) => number, platform: StatRow['platform'] = 'tiktok'): StatRow[] =>
    Array.from({ length: n }, (_, i) => { const t = dayStart(now - (n - 1 - i) * DAY); return { id: `${platform}|d|${t}`, platform, kind: 'day', date: t, metrics: { views: f(i, t) }, importId: 'x' }; });
  it('Summe + Vergleich nur mit genug Vortagen', () => {
    const rows = days(56, (i) => (i < 28 ? 100 : 150));
    const t = total(rows, 'views', periodOf(28, rows, now), 'tiktok')!;
    expect(t.value).toBe(4200); expect(t.prev).toBe(2800); expect(t.change).toBeCloseTo(0.5);
    const t2 = total(days(30, () => 10), 'views', periodOf(28, [], now), 'tiktok')!;
    expect(t2.change).toBeUndefined(); // nur 2 Vortage → kein Vergleich
    const t3 = total(days(42, (i) => (i < 14 ? 100 : 150)), 'views', periodOf(28, [], now), 'tiktok')!;
    expect(t3.change).toBeCloseTo(0.5); // 14 Vortage: Tagesschnitt 150 vs 100, nicht Summe 4200 vs 1400
  });
  it('Trend, Wochentag, Ausreißer', () => {
    const rows = days(42, (i, t) => 100 + i * 5 + (new Date(t).getDay() === 6 ? 80 : 0) + (i === 30 ? 2000 : 0));
    const ins = insights(rows, 'views', periodOf(42, rows, now), 'tiktok');
    expect(ins.find((x) => x.id === 'trend')?.title).toBe('Trend: steigend');
    expect(ins.find((x) => x.id === 'peak')).toBeTruthy();
    expect(ins.find((x) => x.id === 'weekday')?.title).toContain('Samstag');
  });
  it('zu wenig Daten → ehrlich keine Aussage', () => {
    const rows = days(5, () => 10);
    expect(insights(rows, 'views', periodOf(28, rows, now), 'tiktok').map((x) => x.id)).toEqual(['none']);
  });
});
