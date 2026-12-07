import { describe, it, expect, beforeEach } from 'vitest';
import { estimateBytes, proresBitrate, addLog, readLog, clearLog, logCsv } from './exportCenter';

describe('F5 Export-Center', () => {
  it('Größenschätzung: Bitrate × Länge + AAC', () => {
    const b = estimateBytes({ codec: 'h264', bitrate: 10e6, W: 1080, H: 1920, fps: 30, seconds: 60 });
    expect(b / 1e6).toBeGreaterThan(76); expect(b / 1e6).toBeLessThan(78);
  });
  it('ProRes: Nennrate bei 1080p29,97 und Skalierung mit Pixeln/fps', () => {
    expect(proresBitrate(1920, 1080, 29.97, 2) / 1e6).toBeCloseTo(147, 0);
    expect(proresBitrate(1280, 720, 24, 0)).toBeLessThan(proresBitrate(1920, 1080, 30, 0) / 2);
    const mov = estimateBytes({ codec: 'prores', bitrate: 0, W: 1920, H: 1080, fps: 29.97, seconds: 10, prores: 3 });
    expect(mov / 1e6).toBeGreaterThan(270); // 220 Mbit/s ≈ 27,5 MB/s
  });
  describe('Protokoll', () => {
    beforeEach(() => {
      const m = new Map<string, string>();
      (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) };
      clearLog();
    });
    it('neueste zuerst, höchstens 50, CSV mit Kopfzeile', () => {
      for (let i = 0; i < 55; i++) addLog({ project: `P${i}`, kind: 'einzeln', ok: true, bytes: 1e6 });
      const l = readLog();
      expect(l).toHaveLength(50); expect(l[0].project).toBe('P54');
      addLog({ project: 'Fehler "x"', kind: 'warteschlange', ok: false, error: 'kaputt' });
      const csv = logCsv(readLog()).split('\n');
      expect(csv[0]).toContain('Projekt');
      expect(csv[1]).toContain('"Fehler ""x"""');
      expect(csv[1]).toContain('Fehler: kaputt');
    });
  });
});
