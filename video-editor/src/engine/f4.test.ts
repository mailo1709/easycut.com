import { describe, it, expect } from 'vitest';
import { bezierEase, easeKey, transformAt, curveProgress, sourceTime, rateAt, motionSamples, hasSpeedCurve } from './motion';
import { pasteKeyframes } from './keyframeClip';
import { compCurveDb, COMP_PRESETS } from '../audio/mixMath';
import type { Keyframe } from '../types';

const kf = (t: number, x: number, extra: Partial<Keyframe> = {}): Keyframe => ({ t, x, y: 0.5, scale: 1, rotation: 0, opacity: 1, ...extra });

describe('F4 Bézier-Keyframes', () => {
  it('lineare Griffe ergeben eine Gerade, Endpunkte stimmen', () => {
    for (const u of [0.1, 0.3, 0.5, 0.9]) expect(bezierEase([1 / 3, 1 / 3, 2 / 3, 2 / 3], u)).toBeCloseTo(u, 3);
    expect(easeKey('custom', 0, [0.9, 0, 0.1, 1])).toBe(0);
    expect(easeKey('custom', 1, [0.9, 0, 0.1, 1])).toBe(1);
  });
  it('„Ausholen“-Griffe schwingen über und unter', () => {
    const b: [number, number, number, number] = [0.68, -0.55, 0.27, 1.55];
    expect(Math.min(...[0.05, 0.1, 0.15, 0.2].map((u) => bezierEase(b, u)))).toBeLessThan(0);
    expect(Math.max(...[0.8, 0.85, 0.9].map((u) => bezierEase(b, u)))).toBeGreaterThan(1);
  });
  it('transformAt nutzt die eigene Kurve des Ziel-Keyframes', () => {
    const c = { keyframes: [kf(0, 0), kf(1, 1, { ease: 'custom', bez: [0.9, 0, 0.9, 0.1] })] };
    expect(transformAt(c, 0.5).x).toBeLessThan(0.2); // sehr langsamer Anfang
  });
});

describe('F4 eigene Tempo-Keyframes', () => {
  const c = { start: 0, duration: 4, inPoint: 0, speed: 1, speedCurve: 'custom' as const, speedPts: [0.25, 0.25, 3, 3], reverse: false, freeze: false };
  it('Fortschritt steigt monoton von 0 bis 1, Anfang langsam', () => {
    let prev = -1;
    for (let u = 0; u <= 1.0001; u += 0.05) { const f = curveProgress(c.speedPts, u); expect(f).toBeGreaterThanOrEqual(prev - 1e-9); prev = f; }
    expect(curveProgress(c.speedPts, 0.5)).toBeLessThan(0.3);
    expect(sourceTime(c, 4)).toBeGreaterThan(3.9);
  });
  it('Abspielrate folgt den Punkten, Durchschnitt = Tempo', () => {
    expect(rateAt(c, 0.05)).toBeLessThan(rateAt(c, 0.95));
    let sum = 0; const n = 400;
    for (let i = 0; i < n; i++) sum += rateAt(c, (i + 0.5) / n);
    expect(sum / n).toBeCloseTo(1, 1);
  });
  it('ohne Punkte = konstant', () => {
    expect(hasSpeedCurve({ speedCurve: 'custom' })).toBe(false);
    expect(hasSpeedCurve(c)).toBe(true);
  });
});

describe('F4 Bewegungsunschärfe', () => {
  it('ohne Bewegung oder ohne Stärke nur ein Bild', () => {
    expect(motionSamples({ keyframes: [kf(0, 0.5), kf(1, 0.5)], motionBlur: 1 }, 0.5)).toHaveLength(1);
    expect(motionSamples({ keyframes: [kf(0, 0), kf(1, 1)] }, 0.5)).toHaveLength(1);
  });
  it('schnelle Bewegung → mehrere Zeitpunkte rückwärts innerhalb der Verschlusszeit', () => {
    const s = motionSamples({ keyframes: [kf(0, 0, { ease: 'linear' }), kf(0.5, 1, { ease: 'linear' })], motionBlur: 1 }, 0.25);
    expect(s.length).toBeGreaterThan(3);
    expect(s[0]).toBe(0.25);
    expect(Math.min(...s)).toBeCloseTo(0.25 - 1 / 15, 5);
  });
});

describe('F4 Keyframes einfügen', () => {
  it('verschiebt auf den Abspielkopf, ersetzt Keyframes im Bereich, schneidet am Clip-Ende ab', () => {
    const board = [kf(0, 0), kf(0.5, 1), kf(1, 0)];
    const r = pasteKeyframes([kf(0, 0.2), kf(2.2, 0.3), kf(2.55, 0.4)], board, 2, 2.6);
    expect(r.keyframes.map((k) => k.t)).toEqual([0, 2, 2.5]);
    expect(r.added).toBe(2); expect(r.cut).toBe(1);
  });
});

describe('F4 Kompressor-Kennlinie', () => {
  it('unter der Schwelle unverändert (+Aufholen), darüber geteilt durch Verhältnis', () => {
    const c = { threshold: -20, ratio: 4, attack: 0.01, release: 0.1, makeup: 0 };
    expect(compCurveDb(c, -30)).toBe(-30);
    expect(compCurveDb(c, 0)).toBe(-15);
    expect(compCurveDb(COMP_PRESETS[0].comp, -60)).toBe(-54);
  });
});
