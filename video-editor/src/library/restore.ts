// Audio-Restaurierung (lokal, rein, testbar): Rauschminderung im Spektrum, Hallminderung, Übersteuerungs-Erkennung.
// Arbeitet auf einer Kopie – das Original bleibt immer erhalten.

/** In-place Radix-2-FFT (re/im, Länge Zweierpotenz) */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/**
 * Rauschminderung per Spektral-Subtraktion: Rauschprofil = leiseste 15 % der Blöcke,
 * je Frequenz wird das Profil (× Stärke) abgezogen, mit Untergrenze gegen „Blubbern“.
 * strength 0..1 (0,5 = normal).
 */
export function spectralDenoise(x: Float32Array, strength = 0.5, N = 1024): Float32Array {
  const hop = N / 4, bins = N / 2 + 1;
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const frames: Float64Array[] = [];
  const energies: number[] = [];
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let o = 0; o + N <= x.length; o += hop) {
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float64Array(bins);
    let e = 0;
    for (let k = 0; k < bins; k++) { mag[k] = Math.hypot(re[k], im[k]); e += mag[k]; }
    frames.push(mag); energies.push(e);
  }
  if (frames.length < 4) return x.slice();
  const order = energies.map((e, i) => [e, i]).sort((a, b) => a[0] - b[0]);
  const quiet = order.slice(0, Math.max(2, Math.floor(order.length * 0.15))).map((p) => p[1]);
  const noise = new Float64Array(bins);
  for (const f of quiet) for (let k = 0; k < bins; k++) noise[k] += frames[f][k] / quiet.length;
  const over = 1 + strength * 2.5, floor = 0.12 - strength * 0.08;
  const out = new Float64Array(x.length + N), norm = new Float64Array(x.length + N);
  for (let o = 0, f = 0; o + N <= x.length; o += hop, f++) {
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < bins; k++) {
      const m = frames[f][k];
      const g = m > 1e-12 ? Math.max(floor, 1 - (over * noise[k]) / m) : floor;
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) { out[o + i] += re[i] * win[i]; norm[o + i] += win[i] * win[i]; }
  }
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = norm[i] > 1e-6 ? out[i] / norm[i] : x[i] * floor;
  return y;
}

/**
 * Hall mindern: Abwärts-Expander auf der Hüllkurve. Nachklingende Fahnen (Hüllkurve fällt) werden abgesenkt,
 * Sprachanfänge bleiben unangetastet. amount 0..1.
 */
export function dereverb(x: Float32Array, sr: number, amount = 0.5): Float32Array {
  const fast = Math.exp(-1 / (0.004 * sr)), slow = Math.exp(-1 / (0.12 * sr));
  let ef = 0, es = 0, g = 1;
  const sm = Math.exp(-1 / (0.008 * sr));
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    ef = v > ef ? v : v + (ef - v) * fast;
    es = v > es ? v + (es - v) * 0.5 : v + (es - v) * slow;
    // Verhältnis schnelle/langsame Hüllkurve < 1 → Signal klingt aus (Hall) → absenken
    const r = es > 1e-6 ? Math.min(1, ef / es) : 1;
    const target = Math.pow(r, 1.5 * amount);
    g = target + (g - target) * sm;
    y[i] = x[i] * g;
  }
  return y;
}

/** Übersteuerung finden: Stellen mit ≥ 3 Samples in Folge am Anschlag (|x| ≥ 0,99) */
export function findClipping(chs: Float32Array[], sr: number): { count: number; seconds: number[]; peakDb: number } {
  const seconds: number[] = [];
  let count = 0, peak = 0;
  for (const x of chs) {
    let run = 0;
    for (let i = 0; i < x.length; i++) {
      const v = Math.abs(x[i]);
      if (v > peak) peak = v;
      if (v >= 0.99) { run++; if (run === 3) { count++; const t = Math.round((i / sr) * 10) / 10; if (!seconds.length || t - seconds[seconds.length - 1] >= 0.5) seconds.push(t); } }
      else run = 0;
    }
  }
  return { count, seconds: seconds.slice(0, 50), peakDb: 20 * Math.log10(Math.max(1e-6, peak)) };
}

/** Übersteuerte Spitzen weich abrunden (kubische Interpolation über die Anschlag-Strecke) */
export function declip(x: Float32Array): number {
  let fixed = 0;
  for (let i = 1; i < x.length - 1; i++) {
    if (Math.abs(x[i]) < 0.99) continue;
    let j = i;
    while (j < x.length - 1 && Math.abs(x[j]) >= 0.99) j++;
    if (j - i >= 2 && i >= 2 && j < x.length - 2) {
      const a = x[i - 1], b = x[j], s1 = x[i - 1] - x[i - 2], s2 = x[j + 1] - x[j], L = j - i + 1;
      for (let k = i; k < j; k++) { const t = (k - i + 1) / L; x[k] = (2 * t ** 3 - 3 * t ** 2 + 1) * a + (t ** 3 - 2 * t ** 2 + t) * s1 * L + (-2 * t ** 3 + 3 * t ** 2) * b + (t ** 3 - t ** 2) * s2 * L; }
      fixed++;
    }
    i = j;
  }
  // danach mit Reserve begrenzen
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
  if (pk > 0.98) { const g = 0.98 / pk; for (let i = 0; i < x.length; i++) x[i] *= g; }
  return fixed;
}
