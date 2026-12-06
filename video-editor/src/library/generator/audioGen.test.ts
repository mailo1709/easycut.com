import { describe, it, expect } from 'vitest';
import { sfxSpecs, renderSfx } from './sfx';
import { musicSpecs, renderMusic } from './music';
import { encodeWav, SR } from './synth';

const stats = (s: { L: Float32Array }) => { let peak = 0, sum = 0; for (const x of s.L) { peak = Math.max(peak, Math.abs(x)); sum += x * x; } return { peak, rms: Math.sqrt(sum / s.L.length), nan: s.L.some((x) => !Number.isFinite(x)) }; };

describe('Sound-Generator', () => {
  it('hat viele Soundeffekte mit eindeutigen IDs', () => {
    const l = sfxSpecs();
    expect(l.length).toBeGreaterThan(150);
    expect(new Set(l.map((s) => s.id)).size).toBe(l.length);
  });
  it('jeder Effekt-Typ klingt (nicht still, nicht übersteuert, keine NaN)', () => {
    const seen = new Set<string>();
    for (const sp of sfxSpecs()) {
      if (seen.has(sp.type)) continue;
      seen.add(sp.type);
      const s = renderSfx(sp);
      const st = stats(s);
      expect(st.nan, sp.type).toBe(false);
      expect(st.peak, sp.type).toBeGreaterThan(0.3);
      expect(st.peak, sp.type).toBeLessThanOrEqual(1);
      expect(s.L.length / SR, sp.type).toBeLessThan(16);
    }
  }, 30_000);
  it('gleiche Angaben → gleicher Klang (reproduzierbar)', () => {
    const sp = sfxSpecs()[3];
    expect(renderSfx(sp).L.slice(0, 2000)).toEqual(renderSfx(sp).L.slice(0, 2000));
  });
  it('erzeugt Musik je Stimmung', () => {
    const l = musicSpecs();
    expect(new Set(l.map((s) => s.mood)).size).toBe(7);
    const s = renderMusic(l[0], 4);
    const st = stats(s);
    expect(st.nan).toBe(false);
    expect(st.rms).toBeGreaterThan(0.02);
    expect(st.peak).toBeLessThanOrEqual(1);
  });
  it('schreibt gültige WAV-Dateien', async () => {
    const s = renderSfx(sfxSpecs()[0]);
    const b = encodeWav(s);
    const head = new Uint8Array(await b.slice(0, 12).arrayBuffer());
    expect(String.fromCharCode(...head.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...head.slice(8, 12))).toBe('WAVE');
    expect(b.size).toBe(44 + s.L.length * 4);
  });
});
