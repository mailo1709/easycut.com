import { describe as d, it, expect } from 'vitest';
import { parseMoov, readMoov, describe } from './mediaInfo';

const be = (n: number, len = 4) => { const a = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { a[i] = n & 255; n = Math.floor(n / 256); } return a; };
const s4 = (t: string) => new TextEncoder().encode(t);
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const box = (type: string, ...body: Uint8Array[]) => { const b = cat(...body); return cat(be(8 + b.length), s4(type), b); };
const zeros = (n: number) => new Uint8Array(n);

const key = (k: string) => cat(be(8 + s4(k).length), s4('mdta'), s4(k));
function iphoneMoov(fmt: string, transfer: number, dv: boolean) {
  const tkhd = box('tkhd', zeros(76), be(3840 * 65536), be(2160 * 65536));
  const mdhd = box('mdhd', zeros(12), be(600), be(600 * 10), zeros(4));
  const hdlr = box('hdlr', zeros(8), s4('vide'), zeros(12));
  const colr = box('colr', s4('nclx'), be(9, 2), be(transfer, 2), be(9, 2), new Uint8Array([0]));
  const entryBody = cat(zeros(6), be(1, 2), zeros(16), be(3840, 2), be(2160, 2), zeros(50), colr, dv ? box('dvcC', zeros(24)) : new Uint8Array());
  const stsd = box('stsd', zeros(4), be(1), cat(be(8 + entryBody.length), s4(fmt), entryBody));
  const stts = box('stts', zeros(4), be(1), be(600), be(10));
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', box('stbl', stsd, stts))));
  const keys = box('keys', zeros(4), be(2), key('com.apple.quicktime.model'), key('com.apple.quicktime.camera.lens_model'));
  const val = (i: number, t: string) => { const dta = box('data', be(1), zeros(4), s4(t)); return cat(be(8 + dta.length), be(i), dta); };
  const ilst = box('ilst', val(1, 'iPhone 16 Pro Max'), val(2, 'iPhone 16 Pro Max back camera 6.765mm f/1.78'));
  const meta = box('meta', box('hdlr', zeros(8), s4('mdta'), zeros(12)), keys, ilst);
  const mvhd = box('mvhd', zeros(12), be(600), be(6000), zeros(80));
  return box('moov', mvhd, trak, meta);
}

d('mediaInfo (iPhone-Dateien)', () => {
  it('erkennt 4K 60 fps HEVC + Dolby Vision + HLG + Gerät/Objektiv', () => {
    const m = iphoneMoov('hvc1', 18, true);
    const i = parseMoov(new DataView(m.buffer));
    expect([i.width, i.height, i.fps, i.duration]).toEqual([3840, 2160, 60, 10]);
    expect(i.codecLabel).toBe('HEVC (H.265)');
    expect(i.dolbyVision).toBe(true);
    expect(i.hdr).toBe('HLG');
    expect(i.model).toBe('iPhone 16 Pro Max');
    expect(i.lens).toContain('6.765mm');
    expect(describe(i)).toBe('3840×2160 · 60 fps · HEVC (H.265) · Dolby Vision · HLG (HDR) · iPhone 16 Pro Max · iPhone 16 Pro Max back camera 6.765mm f/1.78');
  });
  it('ProRes ohne HLG/PQ in BT.2020 → „vermutlich Log“', () => {
    const i = parseMoov(new DataView(iphoneMoov('apch', 2, false).buffer));
    expect(i.prores).toBe(true);
    expect(i.codecLabel).toBe('ProRes 422 HQ');
    expect(i.logGuess).toBe(true);
    expect(describe(i)).toContain('vermutlich Log');
  });
  it('findet moov auch hinter mdat (Datei-Ende)', async () => {
    const file = new Blob([box('ftyp', s4('qt  ')), box('mdat', zeros(5000)), iphoneMoov('avc1', 1, false)]);
    const m = await readMoov(file);
    expect(m).not.toBeNull();
    expect(parseMoov(m!).codecLabel).toBe('H.264');
  });
});
