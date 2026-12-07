// Export: WebCodecs (H.264 + AAC) → mp4-muxer. Fallbacks über ffmpeg.wasm.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { Project } from '../types';
import { projectDuration } from '../store/projectStore';
import { Renderer } from '../engine/renderer';
import { renderMix } from '../engine/audio';
import { encodeWav } from '../engine/wav';
import { loadAssets } from '../engine/assets';
import { ensureFont } from '../engine/text';
import { muxWithAudio, encodeWithFFmpeg, encodeProRes } from './ffmpegFallback';
import type { BitrateMode, ProResProfile } from './exportCenter';

export interface ExportOptions {
  bitrate: number; // bit/s
  /** Auflösung der kurzen Seite (720, 1080, 1440, 2160 …) */
  short?: number;
  fps?: number;
  onProgress: (p: number, label: string) => void;
  signal: AbortSignal;
  forceFFmpeg?: boolean;
  /** Video-Codec: H.264 (überall abspielbar) oder HEVC/H.265 (kleinere Dateien, nur wenn das Gerät es kann) */
  codec?: 'h264' | 'hevc' | 'prores';
  /** Bitraten-Modus: variabel (kleiner, Standard) oder konstant (gleichmäßig, für manche Plattformen/Schnittprogramme) */
  bitrateMode?: BitrateMode;
  /** ProRes-Profil (nur codec = 'prores'): 0 Proxy, 1 LT, 2 422, 3 HQ */
  prores?: ProResProfile;
  /** Nur einen Bereich exportieren (In/Out) */
  range?: { from: number; to: number };
}

export interface ExportResult { blob: Blob; method: string; seconds: number; thumb?: string }

// 1080p60 braucht Level 4.2 (0x2a); 1440p Level 5.0 (0x32); 4K Level 5.1/5.2 (0x33/0x34)
const H264_CANDIDATES = ['avc1.640028', 'avc1.64002a', 'avc1.4d0028', 'avc1.4d002a', 'avc1.640032', 'avc1.640033', 'avc1.640034', 'avc1.42e028', 'avc1.42002a'];

// HEVC Main-Profil, Level 4.1 / 5.0 / 5.1 / 5.2
const HEVC_CANDIDATES = ['hvc1.1.6.L123.B0', 'hvc1.1.6.L150.B0', 'hvc1.1.6.L153.B0', 'hvc1.1.6.L156.B0'];

export async function pickVideoConfig(w: number, h: number, fps: number, bitrate: number, codec: 'h264' | 'hevc' = 'h264', bitrateMode: BitrateMode = 'variable'): Promise<VideoEncoderConfig | null> {
  if (typeof (window as any).VideoEncoder === 'undefined') return null;
  for (const c of codec === 'hevc' ? HEVC_CANDIDATES : H264_CANDIDATES) {
    for (const hw of ['prefer-hardware', 'no-preference'] as const) {
      const cfg: VideoEncoderConfig = codec === 'hevc'
        ? { codec: c, width: w, height: h, bitrate, bitrateMode, framerate: fps, hevc: { format: 'hevc' }, hardwareAcceleration: hw } as any
        : { codec: c, width: w, height: h, bitrate, bitrateMode, framerate: fps, avc: { format: 'avc' }, hardwareAcceleration: hw } as any;
      try {
        const s = await VideoEncoder.isConfigSupported(cfg);
        if (s.supported) return s.config ?? cfg;
      } catch {}
    }
  }
  return null;
}

async function pickAudioConfig(): Promise<AudioEncoderConfig | null> {
  if (typeof (window as any).AudioEncoder === 'undefined') return null;
  const cfg: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
  try {
    const s = await AudioEncoder.isConfigSupported(cfg);
    return s.supported ? cfg : null;
  } catch {
    return null;
  }
}

export async function detectCapabilities() {
  const v = await pickVideoConfig(1080, 1920, 30, 10e6);
  const hevc = await pickVideoConfig(1080, 1920, 30, 8e6, 'hevc');
  const v120 = await pickVideoConfig(1080, 1920, 120, 20e6);
  const v4k = await pickVideoConfig(2160, 3840, 30, 40e6);
  const a = await pickAudioConfig();
  const cbr = await pickVideoConfig(1080, 1920, 30, 10e6, 'h264', 'constant');
  return { video: !!v, videoCodec: v?.codec, audio: !!a, hevc: !!hevc, fps120: !!v120, uhd: !!v4k, cbr: !!cbr && (cbr as any).bitrateMode === 'constant' };
}

/** Exportgröße: kurze Seite = short, lange Seite passend (gerade Zahlen für H.264) */
export function exportDims(w: number, h: number, short: number) {
  const k = short / Math.min(w, h);
  return { W: Math.round((w * k) / 2) * 2, H: Math.round((h * k) / 2) * 2 };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function exportProject(project: Project, opts: ExportOptions): Promise<ExportResult> {
  const t0 = performance.now();
  const d = project.data;
  const { W, H } = exportDims(d.width, d.height, opts.short ?? Math.min(d.width, d.height));
  const fps = opts.fps ?? d.fps;
  const from = opts.range ? Math.max(0, opts.range.from) : 0;
  const duration = opts.range ? Math.max(0, Math.min(opts.range.to, projectDuration(d)) - from) : projectDuration(d);
  if (duration <= 0) throw new Error('Das Projekt ist leer.');
  const frames = Math.ceil(duration * fps);
  const { signal, onProgress } = opts;
  const check = () => { if (signal.aborted) throw new DOMException('Abgebrochen', 'AbortError'); };

  await loadAssets(d.clips.flatMap((c) => [c.assetId, c.transitionIn?.mask]));
  await Promise.all([...new Set(d.clips.filter((c) => c.text).map((c) => c.text!.font))].map(ensureFont));

  onProgress(0, 'Ton wird gemischt …');
  const mix = await renderMix(d, frames / fps, 48000, from);
  check();

  const canvas = document.createElement('canvas');
  const renderer = new Renderer(canvas, W, H, true);
  renderer.originals = true; // Export immer aus den Originaldateien (nie aus Proxys)
  let thumb: string | undefined;
  const thumbFrame = Math.min(frames - 1, Math.round(fps * 1.5));
  const renderAt = async (i: number) => {
    const t = from + i / fps;
    await renderer.prepareExact(d, t);
    renderer.render(d, t);
    if (i === thumbFrame) {
      const tc = document.createElement('canvas');
      const k = 320 / Math.max(W, H);
      tc.width = Math.round(W * k); tc.height = Math.round(H * k);
      tc.getContext('2d')!.drawImage(canvas, 0, 0, tc.width, tc.height);
      thumb = tc.toDataURL('image/jpeg', 0.7);
    }
  };

  try {
    if (opts.codec === 'prores') {
      // ── ProRes (.mov) über ffmpeg.wasm: verlustfreie PNG-Einzelbilder → prores_ks, Ton als PCM ──
      onProgress(0, 'ffmpeg.wasm wird geladen …');
      const profile = opts.prores ?? 0;
      const blob = await encodeProRes(
        frames, fps, profile,
        async (i) => { await renderAt(i); return new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png')); },
        encodeWav(mix),
        (p) => onProgress(p * 0.97, `ProRes wird kodiert (langsam) … Bild ${Math.round(p * frames)}/${frames}`),
        signal,
      );
      onProgress(1, 'Fertig');
      return { blob, method: `ffmpeg.wasm (ProRes ${['Proxy', 'LT', '422', 'HQ'][profile]} + PCM, MOV)`, seconds: (performance.now() - t0) / 1000, thumb };
    }
    const codec = opts.codec ?? 'h264';
    const mode = opts.bitrateMode ?? 'variable';
    let vcfg = opts.forceFFmpeg ? null : await pickVideoConfig(W, H, fps, opts.bitrate, codec, mode);
    // Konstante Bitrate nicht möglich? Ehrlich auf variabel zurückfallen und das im Ergebnis vermerken
    let cbrFallback = false;
    if (vcfg && mode === 'constant' && (vcfg as any).bitrateMode !== 'constant') { cbrFallback = true; }
    if (!vcfg && mode === 'constant' && !opts.forceFFmpeg) { vcfg = await pickVideoConfig(W, H, fps, opts.bitrate, codec, 'variable'); cbrFallback = !!vcfg; }
    if (!vcfg && codec === 'hevc') throw new Error('HEVC wird auf diesem Gerät in dieser Größe nicht unterstützt – bitte H.264 wählen.');
    if (!vcfg) {
      // ── Kompletter ffmpeg.wasm-Fallback ──
      onProgress(0, 'ffmpeg.wasm wird geladen …');
      const blob = await encodeWithFFmpeg(
        frames, fps,
        async (i) => { await renderAt(i); return new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', 0.92)); },
        encodeWav(mix),
        (p) => onProgress(p * 0.97, `Kodieren (ffmpeg) … Bild ${Math.round(p * frames)}/${frames}`),
        signal, opts.bitrate, mode === 'constant',
      );
      return { blob, method: `ffmpeg.wasm (x264 ${mode === 'constant' ? 'CBR' : 'VBR'} + AAC)`, seconds: (performance.now() - t0) / 1000, thumb };
    }

    const acfg = await pickAudioConfig();
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: codec === 'hevc' ? 'hevc' : 'avc', width: W, height: H, frameRate: fps },
      ...(acfg ? { audio: { codec: 'aac' as const, numberOfChannels: 2, sampleRate: 48000 } } : {}),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encErr: any = null;
    const venc = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encErr = e; },
    });
    venc.configure(vcfg);

    // Ton kodieren (falls AudioEncoder mit AAC vorhanden)
    if (acfg) {
      onProgress(0, 'Ton wird kodiert …');
      const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta as any), error: (e) => { encErr = e; } });
      aenc.configure(acfg);
      const L = mix.getChannelData(0), R = mix.getChannelData(1);
      const CH = 4800;
      for (let o = 0; o < mix.length; o += CH) {
        const n = Math.min(CH, mix.length - o);
        const buf = new Float32Array(n * 2);
        buf.set(L.subarray(o, o + n), 0);
        buf.set(R.subarray(o, o + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((o / 48000) * 1e6), data: buf });
        aenc.encode(ad);
        ad.close();
        if (aenc.encodeQueueSize > 20) await tick();
      }
      await aenc.flush();
      aenc.close();
    }

    const frameDur = Math.round(1e6 / fps);
    for (let i = 0; i < frames; i++) {
      check();
      if (encErr) throw encErr;
      await renderAt(i);
      const vf = new VideoFrame(canvas, { timestamp: i * frameDur, duration: frameDur });
      venc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
      vf.close();
      while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (i % 3 === 0) onProgress((i / frames) * (acfg ? 0.99 : 0.9), `Video wird kodiert … Bild ${i + 1}/${frames}`);
    }
    await venc.flush();
    venc.close();
    if (encErr) throw encErr;
    muxer.finalize();
    let blob = new Blob([target.buffer], { type: 'video/mp4' });
    let method = `WebCodecs (${vcfg.codec} ${cbrFallback ? 'VBR – konstant nicht unterstützt' : mode === 'constant' ? 'CBR' : 'VBR'}${acfg ? ' + AAC' : ''})`;
    if (!acfg) {
      onProgress(0.92, 'Ton wird mit ffmpeg.wasm hinzugefügt …');
      blob = await muxWithAudio(new Uint8Array(target.buffer), encodeWav(mix));
      method += ' + ffmpeg.wasm (AAC)';
    }
    onProgress(1, 'Fertig');
    return { blob, method, seconds: (performance.now() - t0) / 1000, thumb };
  } finally {
    renderer.destroy();
  }
}
