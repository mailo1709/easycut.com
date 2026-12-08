import { describe, it, expect } from 'vitest';
import { fft, spectralDenoise, dereverb, findClipping, declip } from './restore';
import { rms } from './dsp';

const SR = 16000;
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

describe('Audio-Restaurierung', () => {
  it('FFT hin und zurück ergibt das Signal', () => {
    const re = new Float64Array(64).map((_, i) => Math.sin(i)), im = new Float64Array(64);
    const orig = re.slice();
    fft(re, im); fft(re, im, true);
    re.forEach((v, i) => expect(v).toBeCloseTo(orig[i], 9));
  });
  it('Spektral-Rauschminderung senkt Rauschen deutlich, Ton bleibt', () => {
    const n = SR * 2, x = new Float32Array(n), tone = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / SR; tone[i] = t > 1 ? 0.3 * Math.sin(2 * Math.PI * 440 * t) : 0; x[i] = tone[i] + 0.03 * rnd(); }
    const y = spectralDenoise(x, 0.6);
    const noiseBefore = rms(x.subarray(2000, SR - 2000)), noiseAfter = rms(y.subarray(2000, SR - 2000));
    expect(noiseAfter).toBeLessThan(noiseBefore * 0.35);
    const toneAfter = rms(y.subarray(SR + 2000, n - 2000)), toneBefore = rms(tone.subarray(SR + 2000, n - 2000));
    expect(toneAfter / toneBefore).toBeGreaterThan(0.85);
  });
  it('Hallminderung senkt ausklingende Fahnen stärker als den Einsatz', () => {
    const n = SR, x = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / SR; const env = t < 0.1 ? 1 : Math.exp(-(t - 0.1) * 6); x[i] = env * Math.sin(2 * Math.PI * 300 * t); }
    const y = dereverb(x, SR, 0.8);
    const head = rms(y.subarray(200, 1400)) / rms(x.subarray(200, 1400));
    const tail = rms(y.subarray(6000, 12000)) / rms(x.subarray(6000, 12000));
    expect(head).toBeGreaterThan(0.85);
    expect(tail).toBeLessThan(head * 0.8);
  });
  it('findet Übersteuerung und rundet sie ab', () => {
    const x = new Float32Array(SR);
    for (let i = 0; i < SR; i++) x[i] = Math.max(-1, Math.min(1, 1.6 * Math.sin((2 * Math.PI * 100 * i) / SR)));
    const r = findClipping([x], SR);
    expect(r.count).toBeGreaterThan(50);
    expect(r.peakDb).toBeCloseTo(0, 1);
    expect(declip(x)).toBeGreaterThan(50);
    expect(findClipping([x], SR).count).toBe(0);
    expect(findClipping([new Float32Array(100).fill(0.5)], SR).count).toBe(0);
  });
});
