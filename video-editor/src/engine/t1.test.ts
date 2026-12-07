import { describe, it, expect, vi } from 'vitest';
vi.mock('../store/actions', () => ({ baseClip: () => ({}) }));
vi.mock('../db/db', () => ({ db: {}, getSetting: async (_k: string, d: unknown) => d, setSetting: async () => {} }));
import { textAnimState } from './effects';
import { parseTextFile, textToFile, TEXT_FILE_KIND } from './textTemplates';
import { TEXT_PRESETS } from './text';

describe('T1 Text-Vorlagen', () => {
  it('Export und Import ergeben denselben Stil', () => {
    const style = { kind: 'title' as const, content: 'Hallo\nWelt', font: 'Anton', size: 90, color: '#ffcc00', letterSpacing: 6, lineHeight: 1.4, deco: 'arrow' as const, arrowDir: 'down' as const, decoColor: 'rgba(255,255,255,0.9)', gradient: { on: true, from: '#22d3ee', to: '#e879f9', angle: 45 }, glow: { color: '#a855f7', size: 40 }, animStrength: 1.5, animOutDuration: 0.8, words: [{ w: 'x', s: 0, e: 1 }] as any };
    const r = parseTextFile(textToFile('Meine', style));
    expect(r.name).toBe('Meine');
    const { words: _w, ...rest } = style;
    expect(r.style).toEqual(rest);
  });
  it('lehnt fremde Dateien ab', () => {
    expect(() => parseTextFile('{"kind":"other","style":{}}')).toThrow();
    expect(() => parseTextFile('kein json')).toThrow();
  });
  it('filtert unbekannte Felder, falsche Farben und Extremwerte', () => {
    const r = parseTextFile(JSON.stringify({ kind: TEXT_FILE_KIND, style: { evil: '<script>', color: 'url(javascript:x)', size: 1e9, deco: 'bomb', gradient: { on: true, from: 'x', to: '#fff' } } }));
    expect(r.style).not.toHaveProperty('evil');
    expect(r.style).not.toHaveProperty('color');
    expect(r.style).not.toHaveProperty('deco');
    expect(r.style).not.toHaveProperty('gradient');
    expect(r.style.size!).toBeLessThan(1e6);
    expect(r.name).toBe('Importierte Vorlage');
  });
  it('Grafik-Vorlagen sind vorhanden und gültig', () => {
    const g = TEXT_PRESETS.filter((p) => p.group === 'grafik');
    expect(g.length).toBeGreaterThanOrEqual(6);
    for (const p of g) expect(parseTextFile(textToFile(p.label, p.style)).style.kind).toBe(p.style.kind);
    expect(new Set(g.map((p) => p.style.deco)).size).toBeGreaterThanOrEqual(4);
  });
});

describe('T1 Animationsparameter', () => {
  it('Stärke skaliert den Weg', () => {
    const a = textAnimState('slideup', 'none', 1, 0.3, 5);
    const b = textAnimState('slideup', 'none', 1, 0.3, 5, undefined, 1, { strength: 2 });
    expect(Math.abs(b.dy)).toBeCloseTo(Math.abs(a.dy) * 2, 5);
    const z = textAnimState('zoom', 'none', 1, 0.3, 5, undefined, 1, { strength: 0.5 });
    const z1 = textAnimState('zoom', 'none', 1, 0.3, 5);
    expect(z.scale - 1).toBeCloseTo((z1.scale - 1) * 0.5, 5);
  });
  it('eigene Ausblende-Dauer', () => {
    // Ein 0.2 s, Aus 1 s: bei 0.5 s vor Ende läuft die Ausblendung schon
    const s = textAnimState('fade', 'fade', 0.2, 4.5, 5, undefined, 1, { outDur: 1 });
    expect(s.opacity).toBeLessThan(0.9);
    const s0 = textAnimState('fade', 'fade', 0.2, 4.5, 5);
    expect(s0.opacity).toBeCloseTo(1, 3);
  });
});
