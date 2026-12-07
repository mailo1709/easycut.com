import { describe, it, expect } from 'vitest';
import { parseAmount, parseDate, parseCsv, importMoneyCsv, moneyToCsv, moneySums, deadlines, daysUntil, moneyStatusFrom, type Money, type WorkItem } from './workspaceCore';

const D = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const money = (o: Partial<Money>): Money => ({ kind: 'money', id: 'm' + Math.random(), createdAt: 0, date: D(2026, 1, 1), partner: 'X', note: '', cents: 1000, status: 'erhalten', ...o });

describe('Beträge und Daten', () => {
  it('liest deutsche und englische Beträge', () => {
    expect(parseAmount('1.234,56 €')).toBe(123456);
    expect(parseAmount('1,234.56')).toBe(123456);
    expect(parseAmount('250')).toBe(25000);
    expect(parseAmount('-12,5')).toBe(-1250);
    expect(parseAmount('12,50-')).toBe(-1250);
    expect(parseAmount('1.500')).toBe(150000);
    expect(parseAmount('EUR 99.9')).toBe(9990);
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
  it('liest Daten und lehnt ungültige ab', () => {
    expect(parseDate('31.12.2026')).toBe(D(2026, 12, 31));
    expect(parseDate('1.2.26')).toBe(D(2026, 2, 1));
    expect(parseDate('2026-03-05')).toBe(D(2026, 3, 5));
    expect(parseDate('31.02.2026')).toBeNull();
    expect(parseDate('morgen')).toBeNull();
  });
  it('Status-Wörter', () => {
    expect(moneyStatusFrom('Bezahlt')).toBe('erhalten');
    expect(moneyStatusFrom('bestätigt')).toBe('bestaetigt');
    expect(moneyStatusFrom('Geschätzt')).toBe('geschaetzt');
    expect(moneyStatusFrom('???')).toBeNull();
  });
});

describe('CSV', () => {
  it('Trennzeichen und Anführungszeichen', () => {
    expect(parseCsv('a;b\n"x;1";"sag ""hi"""\n')).toEqual([['a', 'b'], ['x;1', 'sag "hi"']]);
    expect(parseCsv('a,b\r\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('Bank-Export: nur Einnahmen, Fehler gemeldet', () => {
    const csv = '﻿Buchungstag;Beguenstigter/Zahlungspflichtiger;Verwendungszweck;Betrag (EUR)\n'
      + '01.03.2026;Reederei Nord;Reel März;1.200,00\n'
      + '02.03.2026;Supermarkt;Einkauf;-45,10\n'
      + 'kaputt;X;Y;10\n'
      + '05.03.2026;TikTok;Creator Rewards;"38,17"\n';
    const r = importMoneyCsv(csv, 'erhalten');
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ partner: 'Reederei Nord', note: 'Reel März', cents: 120000, status: 'erhalten', date: D(2026, 3, 1) });
    expect(r.rows[1].cents).toBe(3817);
    expect(r.skipped.map((s) => s.line)).toEqual([3, 4]);
  });
  it('eigene Liste mit Status und Fällig', () => {
    const r = importMoneyCsv('Datum,Partner,Betrag,Status,Fällig\n2026-04-01,Marke A,500,bestätigt,2026-05-01\n2026-04-02,Marke B,80,,\n', 'geschaetzt');
    expect(r.rows[0]).toMatchObject({ status: 'bestaetigt', due: D(2026, 5, 1) });
    expect(r.rows[1].status).toBe('geschaetzt');
  });
  it('ohne Datum/Betrag-Spalte: nichts erfunden', () => {
    const r = importMoneyCsv('Name;Wert2\nA;B\n', 'erhalten');
    expect(r.rows).toHaveLength(0);
    expect(r.skipped[0].reason).toMatch(/Datum/);
  });
  it('Export lässt sich wieder importieren', () => {
    const list = [money({ partner: 'A; B', note: 'x"y', cents: 123456, status: 'bestaetigt', due: D(2026, 2, 1) })];
    const r = importMoneyCsv(moneyToCsv(list), 'erhalten');
    expect(r.rows[0]).toMatchObject({ partner: 'A; B', note: 'x"y', cents: 123456, status: 'bestaetigt', due: D(2026, 2, 1), date: D(2026, 1, 1) });
  });
});

describe('Auswertung', () => {
  const now = D(2026, 6, 15);
  it('Summen inkl. offen und überfällig', () => {
    const s = moneySums([money({ cents: 100 }), money({ status: 'bestaetigt', cents: 200, due: D(2026, 6, 1) }), money({ status: 'geschaetzt', cents: 300, due: D(2026, 7, 1) })], now);
    expect(s).toMatchObject({ erhalten: 100, bestaetigt: 200, geschaetzt: 300, offen: 500, ueberfaellig: 200 });
  });
  it('Fristen sortiert, Erledigtes fehlt', () => {
    const items: WorkItem[] = [
      { kind: 'task', id: 't1', createdAt: 0, title: 'Schnitt', done: false, due: D(2026, 6, 20) },
      { kind: 'task', id: 't2', createdAt: 0, title: 'Fertig', done: true, due: D(2026, 6, 10) },
      { kind: 'coop', id: 'c1', createdAt: 0, partner: 'Marke', deliverables: '', status: 'zugesagt', deadline: D(2026, 6, 14), contact: '', notes: '' },
      { kind: 'coop', id: 'c2', createdAt: 0, partner: 'Alt', deliverables: '', status: 'abgeschlossen', deadline: D(2026, 6, 1), contact: '', notes: '' },
      money({ id: 'm1', status: 'erhalten', due: D(2026, 6, 1) }),
      money({ id: 'm2', status: 'bestaetigt', due: D(2026, 6, 16) }),
    ];
    const d = deadlines(items, now);
    expect(d.map((x) => x.id)).toEqual(['c1', 'm2', 't1']);
    expect(d[0].days).toBe(-1);
    expect(daysUntil(D(2026, 6, 16), now + 23 * 3600000)).toBe(1);
  });
});
