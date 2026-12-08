// Audio-Werkzeuge: Ton aus Videos extrahieren, Ausschnitte speichern, Stimm-Effekte
import type { Asset, AssetCategory } from '../types';
import { readFile } from '../storage/files';
import { getAudioContext } from '../engine/audioContext';
import { encodeWav } from '../engine/wav';
import { saveBlobAsset } from './importer';
import { computePeaks } from './thumbs';
import { normalize, noiseGate, pitchShift, makeImpulse, saturate } from './dsp';
import { spectralDenoise, dereverb, declip } from './restore';

export async function decodeAsset(a: Asset): Promise<AudioBuffer> {
  const ab = await (await readFile(a.path)).arrayBuffer();
  return new Promise((res, rej) => getAudioContext().decodeAudioData(ab, res, () => rej(new Error('Keine Tonspur gefunden'))));
}

function slice(buf: AudioBuffer, from: number, to: number): AudioBuffer {
  const s = Math.max(0, Math.floor(from * buf.sampleRate));
  const e = Math.min(buf.length, Math.ceil(to * buf.sampleRate));
  const out = getAudioContext().createBuffer(buf.numberOfChannels, Math.max(1, e - s), buf.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(s, e), ch);
  return out;
}

/** Kurze Ein-/Ausblendung gegen Knackser an Schnittkanten */
function declick(buf: AudioBuffer, ms = 8) {
  const n = Math.min(buf.length / 2, Math.round((buf.sampleRate * ms) / 1000));
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const x = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) { const g = i / n; x[i] *= g; x[x.length - 1 - i] *= g; }
  }
}

export async function saveBuffer(buf: AudioBuffer, title: string, category: AssetCategory, sub?: string): Promise<Asset> {
  const a = await saveBlobAsset(encodeWav(buf), { title, category, ext: '.wav', duration: buf.duration, peaks: computePeaks(buf) });
  if (sub) { const { db } = await import('../db/db'); await db.assets.update(a.id, { sub }); a.sub = sub; }
  return a;
}

/** Ton eines Videos (oder Ausschnitt eines Audios) als neues Mediathek-Element speichern */
export async function extractAudio(a: Asset, opts: { from?: number; to?: number; title?: string; category: AssetCategory; sub?: string }): Promise<Asset> {
  const buf = await decodeAsset(a);
  const part = slice(buf, opts.from ?? 0, opts.to ?? buf.duration);
  declick(part);
  return saveBuffer(part, opts.title ?? `${a.title} (Ton)`, opts.category, opts.sub);
}

export const VOICE_FX: { id: string; label: string; icon: string }[] = [
  { id: 'clean', label: 'Nur säubern', icon: '✨' },
  { id: 'deep', label: 'Tief', icon: '🐻' },
  { id: 'high', label: 'Hoch', icon: '🐭' },
  { id: 'radio', label: 'Radio', icon: '📻' },
  { id: 'hall', label: 'Hall', icon: '⛪' },
  { id: 'monster', label: 'Monster', icon: '👹' },
];

export interface VoiceOptions { denoise: boolean; normalize: boolean; fx: string; wind?: boolean; dereverb?: boolean; declip?: boolean; strength?: number }

/** Voiceover bearbeiten: Rauschunterdrückung, Lautheit, Effekt → neue Datei */
export async function processVoice(a: Asset, o: VoiceOptions): Promise<Asset> {
  const src = await decodeAsset(a);
  const sr = src.sampleRate;
  // 1) Mono-Mix
  const mono = new Float32Array(src.length);
  for (let ch = 0; ch < src.numberOfChannels; ch++) { const x = src.getChannelData(ch); for (let i = 0; i < x.length; i++) mono[i] += x[i] / src.numberOfChannels; }
  // 1b) Restaurierung auf der Kopie: Übersteuerung abrunden, Rauschen im Spektrum mindern, Hall mindern
  let x: Float32Array = mono;
  if (o.declip) declip(x);
  if (o.denoise) x = spectralDenoise(x, o.strength ?? 0.5);
  if (o.dereverb) x = dereverb(x, sr, o.strength ?? 0.5);
  // 2) Tonhöhe (vor dem Filtern)
  if (o.fx === 'deep') x = pitchShift(x, 0.8);
  else if (o.fx === 'high') x = pitchShift(x, 1.35);
  else if (o.fx === 'monster') x = pitchShift(x, 0.62);
  // 3) Filterkette offline: Hochpass (Rumpeln), Tiefpass (Zischen), ggf. Radio-Bandpass, Hall
  const tail = o.fx === 'hall' ? 1.6 : 0;
  const OAC = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const ctx: OfflineAudioContext = new OAC(2, x.length + Math.round(tail * sr), sr);
  const inBuf = ctx.createBuffer(1, x.length, sr);
  inBuf.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
  const s = ctx.createBufferSource();
  s.buffer = inBuf;
  let node: AudioNode = s;
  const chain = (n: AudioNode) => { node.connect(n); node = n; };
  if (o.denoise || o.wind || o.fx !== 'radio') { const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.wind ? 130 : 85; chain(hp); }
  // Wind: zweiter Hochpass (steiler) + Tiefen-Absenkung, wo Windböen am lautesten sind
  if (o.wind) { const hp2 = ctx.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.value = 130; chain(hp2); const ls = ctx.createBiquadFilter(); ls.type = 'lowshelf'; ls.frequency.value = 300; ls.gain.value = -6; chain(ls); }
  if (o.denoise) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 11000; chain(lp); }
  if (o.fx === 'radio') {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.9; chain(bp);
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2200; pk.gain.value = 6; chain(pk);
  }
  if (o.fx === 'monster') { const ls = ctx.createBiquadFilter(); ls.type = 'lowshelf'; ls.frequency.value = 200; ls.gain.value = 6; chain(ls); }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.15;
  chain(comp);
  if (o.fx === 'hall') {
    const conv = ctx.createConvolver();
    const [l, r] = makeImpulse(sr, 1.8, 3.2);
    const ir = ctx.createBuffer(2, l.length, sr);
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0); ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    conv.buffer = ir;
    const dry = ctx.createGain(); dry.gain.value = 0.8;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    node.connect(dry).connect(ctx.destination);
    node.connect(conv).connect(wet).connect(ctx.destination);
  } else node.connect(ctx.destination);
  s.start();
  const out = await ctx.startRendering();
  const chs = [out.getChannelData(0), out.getChannelData(1)];
  if (o.denoise) for (const c of chs) noiseGate(c, sr, { floorDb: -12 }); // nach der Spektral-Minderung nur noch sanft
  if (o.fx === 'radio') for (const c of chs) saturate(c, 2.2);
  if (o.normalize) normalize(chs, -18, -1);
  const label = VOICE_FX.find((f) => f.id === o.fx)?.label ?? 'bearbeitet';
  return saveBuffer(out, `${a.title.replace(/ \(.*\)$/, '')} (${label})`, a.category === 'voice' ? 'voice' : 'user');
}
