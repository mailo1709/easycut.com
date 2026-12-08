import { describe, it, expect } from 'vitest';
import { emptyProjectData, type Clip } from '../types';
import { defaultText } from '../engine/text';
import { reframeShift, smoothCenters, reframeKeys, variantData, FACTORY_FORMATS, canReframe } from './formatFactoryCore';

const v = (id: string, extra: Partial<Clip> = {}): Clip => ({ id, track: 'video', start: 0, duration: 4, assetId: 'a', inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const F = (id: string) => FACTORY_FORMATS.find((f) => f.id === id)!;

describe('Format-Fabrik', () => {
  it('Querformat → Hochformat: Person rechts wird in die Mitte geholt, aber nie über den Rand', () => {
    const { dx, dy } = reframeShift(0.7, 0.5, 16 / 9, 9 / 16);
    expect(dy).toBe(0);
    expect(dx).toBeLessThan(0);
    // ganz rechts: Begrenzung, damit kein schwarzer Rand
    const fx = (9 / 16) / (16 / 9), lim = (1 / fx - 1) / 2;
    expect(reframeShift(1, 0.5, 16 / 9, 9 / 16).dx).toBeCloseTo(-lim, 3);
    expect(reframeShift(0.5, 0.5, 16 / 9, 9 / 16).dx).toBeCloseTo(0);
  });
  it('Hochformat → Querformat: senkrechte Verschiebung; gleiches Format: keine', () => {
    expect(reframeShift(0.5, 0.2, 9 / 16, 16 / 9).dy).toBeGreaterThan(0);
    expect(reframeShift(0.9, 0.9, 1, 1)).toEqual({ dx: 0, dy: 0 });
  });
  it('Lücken werden gefüllt und geglättet; ohne Person nichts', () => {
    const s = smoothCenters([{ t: 0, u: null, v: null }, { t: 0.5, u: 0.6, v: 0.5 }, { t: 1, u: null, v: null }, { t: 1.5, u: 0.6, v: 0.5 }]);
    expect(s).toHaveLength(4);
    expect(s.every((c) => Math.abs(c.u - 0.6) < 1e-9)).toBe(true);
    expect(smoothCenters([{ t: 0, u: null, v: null }])).toEqual([]);
  });
  it('Keyframes nur bei spürbarer Änderung', () => {
    const cs = [0, 0.5, 1, 1.5, 2].map((t) => ({ t, u: 0.7, v: 0.5 }));
    expect(reframeKeys(cs, 16 / 9, 9 / 16, 4)).toHaveLength(1);
    const moving = [0, 0.5, 1, 1.5, 2].map((t, i) => ({ t, u: 0.3 + i * 0.1, v: 0.5 }));
    expect(reframeKeys(moving, 16 / 9, 9 / 16, 4).length).toBeGreaterThan(2);
  });
  it('Export-Kopie: Format, Ausschnitt nur bei freien Clips, Texte in sichere Zone, Original unverändert', () => {
    const d = { ...emptyProjectData(), width: 1920, height: 1080, clips: [
      v('free'), v('moving', { keyframes: [{ t: 0, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }] }), v('fit', { fit: 'contain' }),
      { ...v('t'), track: 'text', assetId: undefined, text: { ...defaultText('title', 'Hallo'), y: 0.95 } } as Clip,
    ] };
    const orig = JSON.stringify(d);
    const centers = new Map([['free', [{ t: 0, u: 0.8, v: 0.5 }]], ['moving', [{ t: 0, u: 0.8, v: 0.5 }]], ['fit', [{ t: 0, u: 0.8, v: 0.5 }]]]);
    const r = variantData(d, F('tiktok'), { follow: true, safeText: true }, centers, () => 16 / 9);
    expect(r.data.width).toBe(1080); expect(r.data.height).toBe(1920);
    expect(r.reframed).toBe(1);
    expect(r.data.clips.find((c) => c.id === 'free')!.keyframes![0].x).toBeLessThan(0.5);
    expect(r.data.clips.find((c) => c.id === 'moving')!.keyframes![0].x).toBe(0.5);
    expect(r.texts).toBe(1);
    expect(r.data.clips.find((c) => c.id === 't')!.text!.y).toBeLessThan(0.8);
    expect(JSON.stringify(d)).toBe(orig);
    expect(canReframe(d.clips[3])).toBe(false);
    // Querformat: Texte bleiben
    expect(variantData(d, F('16:9'), { follow: false, safeText: true }, centers, () => 16 / 9).texts).toBe(0);
  });
  it('Plattformen: Reels schiebt Text höher als TikTok (größere Bedienleiste unten)', () => {
    const d = { ...emptyProjectData(), width: 1080, height: 1920, clips: [{ ...v('t'), track: 'text', assetId: undefined, text: { ...defaultText('title', 'Hallo'), y: 0.78 } } as Clip] };
    const y = (id: string) => variantData(d, F(id), { follow: false, safeText: true }, new Map(), () => 9 / 16).data.clips[0].text!.y;
    expect(y('reels')).toBeLessThan(y('tiktok'));
    expect(y('tiktok')).toBeCloseTo(0.72, 5);
  });
});
