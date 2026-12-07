// ffmpeg.wasm (Single-Thread, ohne SharedArrayBuffer) – wird nur geladen, wenn nötig.
// Kern-Dateien sind lokal gebündelt und vom Service Worker vorab gecacht.
import type { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';

let inst: Promise<FFmpeg> | null = null;
let logFn: ((s: string) => void) | null = null;

export function getFFmpeg(): Promise<FFmpeg> {
  if (!inst) {
    inst = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const ff = new FFmpeg();
      ff.on('log', ({ message }) => logFn?.(message));
      await ff.load({ coreURL: new URL(coreURL, location.href).href, wasmURL: new URL(wasmURL, location.href).href });
      return ff;
    })();
    inst.catch(() => { inst = null; });
  }
  return inst;
}

async function u8(b: Blob) { return new Uint8Array(await b.arrayBuffer()); }

/** WebCodecs-Video (ohne Ton) + WAV → MP4 mit AAC */
export async function muxWithAudio(video: Uint8Array, wav: Blob, onLog?: (s: string) => void): Promise<Blob> {
  const ff = await getFFmpeg();
  logFn = onLog ?? null;
  await ff.writeFile('v.mp4', video);
  await ff.writeFile('a.wav', await u8(wav));
  const code = await ff.exec(['-i', 'v.mp4', '-i', 'a.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', 'out.mp4']);
  if (code !== 0) throw new Error('ffmpeg: Muxen fehlgeschlagen');
  const out = (await ff.readFile('out.mp4')) as Uint8Array;
  for (const f of ['v.mp4', 'a.wav', 'out.mp4']) await ff.deleteFile(f).catch(() => {});
  return new Blob([out], { type: 'video/mp4' });
}

/**
 * Kompletter Fallback ohne WebCodecs: Frames als JPEG in Segmenten mit x264 kodieren
 * (begrenzt den Speicherbedarf), dann zusammenfügen und Ton hinzufügen.
 */
export async function encodeWithFFmpeg(
  frames: number,
  fps: number,
  renderJpeg: (i: number) => Promise<Blob>,
  wav: Blob,
  onProgress: (p: number) => void,
  signal: AbortSignal,
  bitrate: number,
  cbr = false,
): Promise<Blob> {
  const ff = await getFFmpeg();
  logFn = null;
  const SEG = fps * 3;
  const segs: string[] = [];
  for (let s = 0; s * SEG < frames; s++) {
    const n = Math.min(SEG, frames - s * SEG);
    for (let k = 0; k < n; k++) {
      if (signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      const i = s * SEG + k;
      await ff.writeFile(`f${String(k).padStart(4, '0')}.jpg`, await u8(await renderJpeg(i)));
      onProgress((i + 0.5) / frames);
    }
    const name = `seg${s}.mp4`;
    const code = await ff.exec([
      '-framerate', String(fps), '-i', 'f%04d.jpg', '-c:v', 'libx264', '-preset', 'ultrafast',
      '-b:v', `${Math.round(bitrate / 1000)}k`,
      ...(cbr ? ['-minrate', `${Math.round(bitrate / 1000)}k`, '-maxrate', `${Math.round(bitrate / 1000)}k`, '-bufsize', `${Math.round(bitrate / 2000)}k`, '-x264-params', 'nal-hrd=cbr'] : []),
      '-pix_fmt', 'yuv420p', '-r', String(fps), name,
    ]);
    if (code !== 0) throw new Error('ffmpeg: Kodieren fehlgeschlagen');
    for (let k = 0; k < n; k++) await ff.deleteFile(`f${String(k).padStart(4, '0')}.jpg`).catch(() => {});
    segs.push(name);
  }
  await ff.writeFile('list.txt', new TextEncoder().encode(segs.map((s) => `file '${s}'`).join('\n')));
  await ff.writeFile('a.wav', await u8(wav));
  const code = await ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'a.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', 'out.mp4']);
  if (code !== 0) throw new Error('ffmpeg: Zusammenfügen fehlgeschlagen');
  const out = (await ff.readFile('out.mp4')) as Uint8Array;
  for (const f of [...segs, 'list.txt', 'a.wav', 'out.mp4']) await ff.deleteFile(f).catch(() => {});
  return new Blob([out], { type: 'video/mp4' });
}

/**
 * ProRes (prores_ks) in MOV: PNG-Einzelbilder (verlustfrei) in 1-Sekunden-Segmenten kodieren,
 * dann ohne Neukodierung zusammenfügen und den Ton als PCM (16 bit) anfügen.
 */
export async function encodeProRes(
  frames: number,
  fps: number,
  profile: 0 | 1 | 2 | 3,
  renderPng: (i: number) => Promise<Blob>,
  wav: Blob,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const ff = await getFFmpeg();
  logFn = null;
  const SEG = Math.max(1, Math.round(fps));
  const segs: string[] = [];
  try {
    for (let s = 0; s * SEG < frames; s++) {
      const n = Math.min(SEG, frames - s * SEG);
      for (let k = 0; k < n; k++) {
        if (signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
        const i = s * SEG + k;
        await ff.writeFile(`p${String(k).padStart(4, '0')}.png`, await u8(await renderPng(i)));
        onProgress((i + 0.5) / frames);
      }
      const name = `seg${s}.mov`;
      const code = await ff.exec(['-framerate', String(fps), '-i', 'p%04d.png', '-c:v', 'prores_ks', '-profile:v', String(profile), '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le', '-r', String(fps), name]);
      for (let k = 0; k < n; k++) await ff.deleteFile(`p${String(k).padStart(4, '0')}.png`).catch(() => {});
      if (code !== 0) throw new Error('ffmpeg: ProRes-Kodierung fehlgeschlagen');
      segs.push(name);
    }
    await ff.writeFile('list.txt', new TextEncoder().encode(segs.map((s) => `file '${s}'`).join('\n')));
    await ff.writeFile('a.wav', await u8(wav));
    const code = await ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'a.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-shortest', 'out.mov']);
    if (code !== 0) throw new Error('ffmpeg: Zusammenfügen fehlgeschlagen');
    const out = (await ff.readFile('out.mov')) as Uint8Array;
    return new Blob([out], { type: 'video/quicktime' });
  } finally {
    for (const f of [...segs, 'list.txt', 'a.wav', 'out.mov']) await ff.deleteFile(f).catch(() => {});
  }
}
