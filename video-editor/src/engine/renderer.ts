// WebGL2-Compositor: zeichnet einen Frame aus dem Projekt (Vorschau und Export)
import type { Clip, ProjectData, Transform } from '../types';
import { VERT, LAYER_FRAG, TRANSITION_FRAG } from './shaders';
import { resolveFrame, visualFade, type VisualRef } from './resolve';
import { getAsset } from './assets';
import { getImage, getVideo, imageReady, seekExact, pauseAllVideos, notify as notifyMedia } from './media';
import { getLut } from '../library/lut';
import { segment } from './segment';
import { clipFilter, filterParams, kenBurns, shake, textAnimState, TRANSITION_INDEX, EFFECT_INDEX, NEUTRAL, type FilterParams } from './effects';
import { transformAt, rateAt, motionSamples } from './motion';
import type { ChromaKey, ColorGrade, Mask } from '../types';
import { activeColor } from '../color/looks';
import { gradeAt, MAX_WIN_PTS, WHEELS, wheelRgb, hasCurves, bakeCurves, curveKey, hslUniform, isNeutralGrade } from '../color/grade';

const MASK_INDEX: Record<string, number> = { none: 0, circle: 1, rect: 2, rounded: 3, heart: 4, star: 5, linear: 6 };
const hexRgb = (hex: string): [number, number, number] => { const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
import { drawText, activeWord } from './text';

type Mode = 'play' | 'still' | 'export';

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): Prog {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)!;
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

interface Target { fb: WebGLFramebuffer; tex: WebGLTexture }

export class Renderer {
  canvas: HTMLCanvasElement;
  W: number;
  H: number;
  private gl!: WebGL2RenderingContext;
  private layer!: Prog;
  private trans!: Prog;
  private vao!: WebGLVertexArrayObject;
  private fbA!: Target;
  private fbB!: Target;
  /** Zwischenbilder für Effekt-Ebenen (Einstellungsebenen) */
  private fbC!: Target;
  private fbD!: Target;
  private imgTex = new Map<string, { tex: WebGLTexture; w: number; h: number }>();
  private vidTex = new Map<string, WebGLTexture>();
  private textTex = new Map<string, { key: string; tex: WebGLTexture }>();
  private textCanvas: HTMLCanvasElement;
  private lost = false;

  constructor(canvas: HTMLCanvasElement, W: number, H: number, preserve = false) {
    this.canvas = canvas;
    this.W = W;
    this.H = H;
    canvas.width = W;
    canvas.height = H;
    this.textCanvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: false, antialias: false, preserveDrawingBuffer: preserve, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 wird nicht unterstützt');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.init(); this.lost = false; });
    this.init();
  }

  private init() {
    const gl = this.gl;
    this.imgTex.clear();
    this.vidTex.clear();
    this.textTex.clear();
    this.lutTex.clear();
    this.emptyLutTex = null;
    this.matteTex.clear();
    this.curveTex.clear();
    this.scopeFb = null;
    this.blank = null;
    this.layer = compile(gl, VERT, LAYER_FRAG);
    this.trans = compile(gl, VERT, TRANSITION_FRAG);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.fbA = this.makeTarget();
    this.fbB = this.makeTarget();
    this.fbC = this.makeTarget();
    this.fbD = this.makeTarget();
  }

  resize(W: number, H: number) {
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    this.textTex.clear();
    this.fbA = this.makeTarget();
    this.fbB = this.makeTarget();
    this.fbC = this.makeTarget();
    this.fbD = this.makeTarget();
  }

  // ── Freistell-Masken (je Clip; Vorschau asynchron, Export exakt) ──
  private matteTex = new Map<string, { tex: WebGLTexture; t: number; busy: boolean; canvas: HTMLCanvasElement }>();
  private blank: WebGLTexture | null = null;
  private blankTex() {
    if (!this.blank) { this.blank = this.newTex(); this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, 1, 1, 0, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4)); }
    return this.blank;
  }
  private matteSource(c: Clip): { src: CanvasImageSource; w: number; h: number } | null {
    const a = getAsset(c.assetId);
    if (a?.kind === 'image') { const img = getImage(a.id); return img ? { src: img as CanvasImageSource, w: img.width, h: img.height } : null; }
    if (a?.kind === 'video') { const v = getVideo(c, this.originals); return v && v.el.readyState >= 2 && v.el.videoWidth ? { src: v.el, w: v.el.videoWidth, h: v.el.videoHeight } : null; }
    return null;
  }
  private uploadMatte(c: Clip, cv: HTMLCanvasElement, t: number) {
    const gl = this.gl;
    let e = this.matteTex.get(c.id);
    if (!e) { e = { tex: this.newTex(), t: -1, busy: false, canvas: cv }; this.matteTex.set(c.id, e); }
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    e.t = t; e.canvas = cv;
  }
  /** Vorschau: letzte Maske benutzen und im Hintergrund eine neue rechnen */
  private matteFor(c: Clip, t: number): WebGLTexture | null {
    const e = this.matteTex.get(c.id);
    const imgAsset = getAsset(c.assetId)?.kind === 'image';
    const stale = !e || (!imgAsset && Math.abs(e.t - t) > 1 / 60);
    if (stale && !e?.busy && !this.exactMattes) {
      const s = this.matteSource(c);
      if (s) {
        if (e) e.busy = true; else this.matteTex.set(c.id, { tex: this.newTex(), t: -1, busy: true, canvas: document.createElement('canvas') });
        segment(s.src, s.w, s.h).then((cv) => { if (!this.lost) { this.uploadMatte(c, cv, t); notifyMedia(); } })
          .catch((err) => console.warn('Freistellen:', err))
          .finally(() => { const x = this.matteTex.get(c.id); if (x) x.busy = false; });
      }
    }
    return e && e.t >= 0 ? e.tex : null;
  }
  /** Export: Maske exakt für dieses Bild rechnen (wird von prepareExact aufgerufen) */
  private exactMattes = false;
  async prepareMattes(refs: VisualRef[]) {
    this.exactMattes = true;
    for (const r of refs) {
      if (!r.clip.cutout) continue;
      const s = this.matteSource(r.clip);
      if (!s) continue;
      const cv = await segment(s.src, s.w, s.h);
      this.uploadMatte(r.clip, cv, r.srcTime);
    }
  }

  /** Masken-Textur für Luma-Übergänge (Einheit 2); ohne Maske → normale Überblendung */
  private bindLumaMask(tr?: { mask?: string; softness?: number; invert?: boolean }) {
    const gl = this.gl, T = this.trans;
    let tex: WebGLTexture | null = null;
    if (tr?.mask) {
      const cached = this.imgTex.get(tr.mask);
      if (cached) tex = cached.tex;
      else {
        const img = getImage(tr.mask);
        if (img) {
          tex = this.newTex();
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as any);
          this.imgTex.set(tr.mask, { tex, w: img.width, h: img.height });
        }
      }
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex ?? this.blankTex());
    gl.uniform1i(T.u.uMask, 2);
    gl.uniform1f(T.u.uSoft, tr?.softness ?? 0.08);
    gl.uniform1i(T.u.uInvert, tr?.invert ? 1 : 0);
    if (tr && !tex) gl.uniform1i(T.u.uType, 0); // Maske noch nicht geladen → kurz Überblendung
    else if (tr) gl.uniform1i(T.u.uType, 99);
  }

  private lutTex = new Map<string, { tex: WebGLTexture; size: number }>();
  private emptyLutTex: WebGLTexture | null = null;
  private tex3d(size: number, data: Uint8Array): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
    // 3D-Texturen dürfen nicht mit Premultiply/Flip hochgeladen werden → kurz abschalten
    const pm = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL), fy = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pm);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, fy);
    return t;
  }
  private emptyLut() { return (this.emptyLutTex ??= this.tex3d(2, new Uint8Array(32))); }
  private lutTexture(id: string) {
    let e = this.lutTex.get(id);
    if (!e) {
      const d = getLut(id);
      if (!d) return null;
      e = { tex: this.tex3d(d.size, d.data), size: d.size };
      this.lutTex.set(id, e);
    }
    return e;
  }

  // ── Farbseite ──
  /** Originaldateien statt Proxys (Export, Einzelbild) */
  originals = false;
  /** Vorher/Nachher-Trennlinie (0..1, links = ohne Farbkorrektur); < 0 = aus. Nur Vorschau. */
  split = -1;
  /** Farbkorrektur kurz abschalten (Pipette misst die Ausgangsfarbe) */
  private skipGrade = false;
  /** Nach jedem Bild ein verkleinertes Abbild an die Messanzeigen geben */
  tap: { want(): boolean; send(px: Uint8Array, w: number, h: number): void } | null = null;
  private curveTex = new Map<string, WebGLTexture>();
  private curveTexture(g: ColorGrade) {
    const key = curveKey(g);
    let t = this.curveTex.get(key);
    if (!t) {
      const gl = this.gl;
      if (this.curveTex.size > 64) { for (const x of this.curveTex.values()) gl.deleteTexture(x); this.curveTex.clear(); }
      t = this.newTex();
      const pm = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bakeCurves(g));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pm);
      this.curveTex.set(key, t);
    }
    return t;
  }
  private bindGrade(g: ColorGrade | undefined) {
    const gl = this.gl, L = this.layer;
    const on = !!g && !this.skipGrade && (!isNeutralGrade(g) || !!g.window);
    gl.uniform1i(L.u.uGrade, on ? 1 : 0);
    gl.uniform1f(L.u.uSplit, this.split);
    gl.uniform1i(L.u.uCurve, 3);
    gl.activeTexture(gl.TEXTURE3);
    const curves = on && hasCurves(g);
    gl.bindTexture(gl.TEXTURE_2D, curves ? this.curveTexture(g!) : this.blankTex());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(L.u.uCurves, curves ? 1 : 0);
    const w = on ? g!.window : undefined;
    gl.uniform1i(L.u.uWin, w ? ({ circle: 1, rect: 2, linear: 3, free: 4 } as const)[w.shape] ?? 0 : 0);
    if (w) {
      gl.uniform4f(L.u.uWinRect, w.x, w.y, Math.max(0.01, w.w), Math.max(0.01, w.h));
      gl.uniform1f(L.u.uWinRot, (-w.rot * Math.PI) / 180);
      gl.uniform1f(L.u.uWinFeather, w.feather);
      gl.uniform1i(L.u.uWinInvert, w.invert ? 1 : 0);
      const pts = (w.pts ?? []).slice(0, MAX_WIN_PTS);
      gl.uniform1i(L.u.uWinN, w.shape === 'free' ? pts.length : 0);
      if (pts.length) { const a = new Float32Array(MAX_WIN_PTS * 2); pts.forEach(([x, y], i) => { a[i * 2] = x; a[i * 2 + 1] = y; }); gl.uniform2fv(L.u['uWinPts[0]'] ?? L.u.uWinPts, a); }
    }
    if (!on) { gl.uniform1i(L.u.uQual, 0); gl.uniform1f(L.u.uSharp, 0); return; }
    const amt = Object.fromEntries(WHEELS.map((w) => [w.id, w.amount]));
    gl.uniform3fv(L.u.uLift, wheelRgb(g!.lift, amt.lift));
    gl.uniform3fv(L.u.uGamma, wheelRgb(g!.gamma, amt.gamma));
    gl.uniform3fv(L.u.uGain, wheelRgb(g!.gain, amt.gain));
    gl.uniform3fv(L.u.uOffs, wheelRgb(g!.offset, amt.offset));
    gl.uniform1f(L.u.uTintG, g!.tint ?? 0);
    gl.uniform1f(L.u.uVib, g!.vibrance ?? 0);
    gl.uniform1f(L.u.uShad, g!.shadows ?? 0);
    gl.uniform1f(L.u.uHigh, g!.highlights ?? 0);
    gl.uniform1f(L.u.uWhite, g!.whites ?? 0);
    gl.uniform1f(L.u.uBlack, g!.blacks ?? 0);
    gl.uniform1f(L.u.uHueG, g!.hue ?? 0);
    gl.uniform1f(L.u.uSharp, g!.sharpen ?? 0);
    const hsl = hslUniform(g);
    gl.uniform1i(L.u.uHslOn, hsl.some((v) => v !== 0) ? 1 : 0);
    gl.uniform3fv(L.u['uHsl[0]'] ?? L.u.uHsl, hsl);
    const q = g!.qual;
    gl.uniform1i(L.u.uQual, q?.on ? 1 : 0);
    if (q?.on) {
      gl.uniform1i(L.u.uQShow, q.show ? 1 : 0);
      gl.uniform1i(L.u.uQInvert, q.invert ? 1 : 0);
      gl.uniform3f(L.u.uQHue, q.hue, q.width, q.soft);
      gl.uniform4f(L.u.uQRange, q.sat[0], q.sat[1], q.lum[0], q.lum[1]);
      gl.uniform3f(L.u.uQCorr, q.dHue, q.dSat, q.dLum);
    }
  }

  /** Farbe an einer Stelle der Vorschau messen (x/y 0..1); raw = ohne Farbkorrektur (für die Farbauswahl der Farbseite) */
  pick(d: ProjectData, t: number, x: number, y: number, raw = true): [number, number, number] {
    const gl = this.gl;
    const split = this.split;
    this.skipGrade = raw; this.split = -1;
    try { this.render(d, t, true); } finally { this.skipGrade = false; this.split = split; }
    const px = new Uint8Array(4 * 9);
    const X = Math.max(0, Math.min(this.W - 3, Math.round(x * this.W) - 1)), Y = Math.max(0, Math.min(this.H - 3, Math.round((1 - y) * this.H) - 1));
    gl.readPixels(X, Y, 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const avg = [0, 1, 2].map((c) => { let s = 0; for (let i = 0; i < 9; i++) s += px[i * 4 + c]; return s / 9 / 255; }) as [number, number, number];
    this.render(d, t);
    return avg;
  }

  private scopeFb: { fb: WebGLFramebuffer; rb: WebGLRenderbuffer; w: number; h: number } | null = null;
  private lastTap = 0;
  /** Verkleinertes Bild für die Messanzeigen (höchstens ~6× pro Sekunde) */
  private sendTap() {
    if (!this.tap?.want()) return;
    const now = performance.now();
    if (now - this.lastTap < 160) return;
    this.lastTap = now;
    const gl = this.gl;
    const w = 180, h = Math.max(2, Math.round((180 * this.H) / this.W));
    if (!this.scopeFb || this.scopeFb.w !== w || this.scopeFb.h !== h) {
      const rb = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      this.scopeFb = { fb, rb, w, h };
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scopeFb.fb);
    gl.blitFramebuffer(0, 0, this.W, this.H, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scopeFb.fb);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Zeilen umdrehen (WebGL liest von unten)
    const row = w * 4, flip = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) flip.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    this.tap.send(flip, w, h);
  }

  private newTex(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private makeTarget(): Target {
    const gl = this.gl;
    const tex = this.newTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.W, this.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex };
  }

  /** Textur für einen visuellen Clip (Bild oder Video) */
  private sourceTex(clip: Clip): { tex: WebGLTexture; w: number; h: number } | null {
    const gl = this.gl;
    const a = getAsset(clip.assetId);
    if (!a) return null;
    if (a.kind === 'image') {
      const cached = this.imgTex.get(a.id);
      if (cached) return cached;
      const img = getImage(a.id);
      if (!img) return null;
      const tex = this.newTex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as any);
      const e = { tex, w: img.width, h: img.height };
      this.imgTex.set(a.id, e);
      return e;
    }
    if (a.kind === 'video') {
      const v = getVideo(clip, this.originals);
      if (!v || v.el.readyState < 2 || !v.el.videoWidth) return null;
      let tex = this.vidTex.get(clip.id);
      if (!tex) { tex = this.newTex(); this.vidTex.set(clip.id, tex); }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v.el);
      } catch {
        return null;
      }
      return { tex, w: v.el.videoWidth, h: v.el.videoHeight };
    }
    return null;
  }

  private drawLayer(
    tex: WebGLTexture, tw: number, th: number,
    o: {
      fit: 'cover' | 'contain' | 'full'; zoom: number; ox: number; oy: number; pivot?: [number, number]; opacity: number; filter?: FilterParams; seed?: number;
      lut?: string; lutMix?: number; lut2?: string; lut2Mix?: number; matte?: WebGLTexture | null; grade?: ColorGrade;
      scale?: number; rot?: number; recenter?: boolean; flipX?: boolean; flipY?: boolean; crop?: { l: number; t: number; r: number; b: number }; chroma?: ChromaKey; mask?: Mask; effect?: number; fx?: number; time?: number;
    },
  ) {
    const gl = this.gl;
    const L = this.layer;
    gl.useProgram(L.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(L.u.uTex, 0);
    gl.uniform1i(L.u.uMatte, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, o.matte ?? this.blankTex());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(L.u.uUseMatte, o.matte ? 1 : 0);
    gl.uniform1i(L.u.uLut, 1);
    const lt = o.lut ? this.lutTexture(o.lut) : null;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lt?.tex ?? this.emptyLut());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(L.u.uLutMix, lt ? Math.max(0, Math.min(1, o.lutMix ?? 1)) : 0);
    gl.uniform1f(L.u.uLutSize, lt?.size ?? 2);
    const lt2 = o.lut2 ? this.lutTexture(o.lut2) : null;
    gl.uniform1i(L.u.uLut2, 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_3D, lt2?.tex ?? this.emptyLut());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(L.u.uLut2Mix, lt2 ? Math.max(0, Math.min(1, o.lut2Mix ?? 1)) : 0);
    gl.uniform1f(L.u.uLut2Size, lt2?.size ?? 2);
    const cr = o.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const cw = Math.max(0.02, 1 - cr.l - cr.r), ch = Math.max(0.02, 1 - cr.t - cr.b);
    gl.uniform4f(L.u.uCrop, cr.l, cr.t, cr.l + cw, cr.t + ch);
    gl.uniform2f(L.u.uFlip, o.flipX ? 1 : 0, o.flipY ? 1 : 0);
    const ra = (tw * cw) / (th * ch);
    const ro = this.W / this.H;
    let fx = 1, fy = 1;
    if (o.fit === 'cover') { if (ra > ro) fx = ro / ra; else fy = ra / ro; }
    else if (o.fit === 'contain') { if (ra > ro) fy = ra / ro; else fx = ro / ra; }
    gl.uniform2f(L.u.uFit, fx, fy);
    gl.uniform2f(L.u.uPivot, o.pivot?.[0] ?? 0.5, o.pivot?.[1] ?? 0.5);
    gl.uniform1f(L.u.uScale, Math.max(0.01, o.scale ?? 1));
    gl.uniform1f(L.u.uRot, o.rot ?? 0);
    gl.uniform1f(L.u.uAspect, this.W / this.H);
    gl.uniform1i(L.u.uRecenter, o.recenter ? 1 : 0);
    gl.uniform1f(L.u.uZoom, o.zoom);
    gl.uniform2f(L.u.uOffset, o.ox, o.oy);
    gl.uniform1f(L.u.uOpacity, o.opacity);
    const ck = o.chroma;
    gl.uniform1i(L.u.uChroma, ck ? 1 : 0);
    if (ck) { gl.uniform3fv(L.u.uKeyColor, hexRgb(ck.color)); gl.uniform1f(L.u.uSim, ck.similarity); gl.uniform1f(L.u.uSmooth, ck.smoothness); }
    const m = o.mask;
    gl.uniform1i(L.u.uMask, m ? MASK_INDEX[m.shape] ?? 0 : 0);
    if (m) { gl.uniform4f(L.u.uMaskRect, m.x, m.y, m.w, m.h); gl.uniform1f(L.u.uMaskFeather, m.feather); gl.uniform1i(L.u.uMaskInvert, m.invert ? 1 : 0); }
    gl.uniform1i(L.u.uEffect, o.effect ?? 0);
    gl.uniform1f(L.u.uFx, o.fx ?? 0.7);
    gl.uniform1f(L.u.uTime, o.time ?? 0);
    const f = o.filter;
    gl.uniform1i(L.u.uFilter, f && f !== NEUTRAL ? 1 : 0);
    const F = f ?? NEUTRAL;
    gl.uniform1f(L.u.uExposure, F.exposure);
    gl.uniform1f(L.u.uContrast, F.contrast);
    gl.uniform1f(L.u.uSaturation, F.saturation);
    gl.uniform1f(L.u.uTemperature, F.temperature);
    gl.uniform1f(L.u.uFade, F.fade);
    gl.uniform1f(L.u.uVignette, F.vignette);
    gl.uniform1f(L.u.uGrain, F.grain);
    gl.uniform1f(L.u.uMono, F.mono);
    gl.uniform3fv(L.u.uTint, F.tint);
    gl.uniform3fv(L.u.uShadows, F.shadows);
    gl.uniform3fv(L.u.uHighlights, F.highlights);
    gl.uniform1f(L.u.uSeed, o.seed ?? 0);
    this.bindGrade(o.grade);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private drawVisual(r: VisualRef, t: number, opacityMul = 1) {
    const src = this.sourceTex(r.clip);
    if (!src) return false;
    const c = activeColor(r.clip);
    const kb = kenBurns(c.kenBurns, r.progress);
    const sh = shake(c.shake ?? 0, t);
    // Bewegungsunschärfe aus echter Keyframe-Bewegung: mehrere Zwischenstellungen innerhalb der Verschlusszeit
    const samples = motionSamples(c, r.local);
    const normal = c.track === 'video' || (c.blend ?? 'screen') === 'normal';
    samples.forEach((tl, i) => {
      const w = samples.length === 1 ? 1 : normal ? 1 / (i + 1) : 1 / samples.length;
      this.drawSample(c, r, src, t, transformAt(c, tl), opacityMul * w);
    });
    return true;
  }

  private blurT: Target | null = null;
  /** Szenen-Format: Hintergrund (Unschärfe/Farbe) ganzflächig, dann Clip in ein mittiges Fenster mit eigenem Seitenverhältnis */
  private drawSample(c: Clip, r: VisualRef, src: { tex: WebGLTexture; w: number; h: number }, t: number, tr: Transform, opacityMul: number) {
    const fr = c.frame;
    const ro = this.W / this.H;
    if (!fr || !(fr.aspect > 0) || Math.abs(fr.aspect - ro) < 0.01) return this.drawSampleIn(c, r, src, t, tr, opacityMul);
    const gl = this.gl;
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const op = visualFade(r) * tr.opacity * opacityMul;
    if (fr.bg === 'blur') {
      // Weichzeichnen durch Verkleinern auf ≈ 40 px und lineares Hochskalieren
      const bw = Math.max(8, Math.round(40 * Math.min(1, ro))), bh = Math.max(8, Math.round(40 / Math.max(1, ro)));
      if (!this.blurT) {
        const tex = this.newTex();
        const fb = gl.createFramebuffer()!;
        this.blurT = { fb, tex };
      }
      gl.bindTexture(gl.TEXTURE_2D, this.blurT.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurT.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.blurT.tex, 0);
      gl.viewport(0, 0, bw, bh);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawLayer(src.tex, src.w, src.h, { fit: 'cover', zoom: 1, ox: 0, oy: 0, opacity: 1, recenter: true, crop: c.crop, flipX: c.flipX, flipY: c.flipY, filter: clipFilter(c), grade: gradeAt(c.grade, r.local) });
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, this.W, this.H);
      this.drawLayer(this.blurT.tex, bw, bh, { fit: 'full', zoom: 1.04, ox: 0, oy: 0, opacity: op, recenter: false, flipY: true, filter: { ...NEUTRAL, exposure: -0.35, saturation: 0.9 } });
    } else if (fr.bg === 'color') {
      const [cr, cg, cb] = this.hexToRgb(fr.color || '#000000');
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, this.W, this.H);
      gl.clearColor(cr * op, cg * op, cb * op, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
    }
    // Fenster mittig, so groß wie möglich
    let ww = this.W, wh = this.H;
    if (fr.aspect > ro) wh = Math.round(this.W / fr.aspect); else ww = Math.round(this.H * fr.aspect);
    const x0 = Math.round((this.W - ww) / 2), y0 = Math.round((this.H - wh) / 2);
    const W = this.W, H = this.H;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, ww, wh);
    gl.viewport(x0, y0, ww, wh);
    this.W = ww; this.H = wh;
    try { this.drawSampleIn(c, r, src, t, tr, opacityMul); } finally {
      this.W = W; this.H = H;
      gl.viewport(0, 0, W, H);
      gl.disable(gl.SCISSOR_TEST);
    }
  }

  private drawSampleIn(c: Clip, r: VisualRef, src: { tex: WebGLTexture; w: number; h: number }, t: number, tr: Transform, opacityMul: number) {
    const kb = kenBurns(c.kenBurns, r.progress);
    const sh = shake(c.shake ?? 0, t);
    this.drawLayer(src.tex, src.w, src.h, {
      fit: c.fit ?? 'cover',
      zoom: kb.zoom * sh.zoom,
      ox: kb.ox + sh.ox,
      oy: kb.oy + sh.oy,
      pivot: [tr.x, tr.y], scale: tr.scale, rot: (tr.rotation * Math.PI) / 180, recenter: true,
      flipX: c.flipX, flipY: c.flipY, crop: c.crop, lut: c.lut, lutMix: c.lutIntensity ?? 1, lut2: c.lut2, lut2Mix: c.lut2Intensity ?? 1,
      matte: c.cutout ? this.matteFor(c, r.srcTime) : null,
      opacity: visualFade(r) * tr.opacity * opacityMul,
      filter: clipFilter(c), grade: gradeAt(c.grade, r.local),
      seed: Math.floor(t * 24) * 0.37,
      chroma: c.chroma, mask: c.mask && c.mask.shape !== 'none' ? c.mask : undefined,
      effect: c.effect ? EFFECT_INDEX[c.effect] ?? 0 : 0, fx: c.effectIntensity ?? 0.7, time: r.local * (c.effectSpeed ?? 1),
    });
  }

  private setBlend(mode: Clip['blend']) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    switch (mode) {
      case 'screen': gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); break;
      case 'add': gl.blendFunc(gl.ONE, gl.ONE); break;
      case 'multiply': gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA); break;
      default: gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  private drawTextClip(r: VisualRef) {
    const c = r.clip;
    const s = c.text;
    if (!s) return;
    const gl = this.gl;
    const anim = textAnimState(s.animIn, s.animOut, s.animDuration, r.local, c.duration, s.loop, s.loopSpeed ?? 1, { strength: s.animStrength, outDur: s.animOutDuration });
    const chars = Math.round(anim.chars * 200) / 200;
    const words = Math.round(anim.words * 200) / 200;
    const active = activeWord(s, r.local);
    // Lauftext: Position wird direkt ins Textbild gezeichnet (Text darf breiter als das Bild sein)
    const marquee = s.loop === 'marquee' ? { local: Math.round(r.local * 120) / 120, speed: s.loopSpeed ?? 1 } : undefined;
    const key = JSON.stringify(s) + '|' + chars + '|' + words + '|' + this.W + '|' + active + '|' + (marquee?.local ?? '');
    let e = this.textTex.get(c.id);
    if (!e || e.key !== key) {
      const cv = this.textCanvas;
      if (cv.width !== this.W || cv.height !== this.H) { cv.width = this.W; cv.height = this.H; }
      const ctx = cv.getContext('2d')!;
      ctx.clearRect(0, 0, cv.width, cv.height);
      drawText(ctx, s, this.W, this.H, chars, active, { words, marquee });
      const tex = e?.tex ?? this.newTex();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      e = { key, tex };
      this.textTex.set(c.id, e);
    }
    // Keyframes (z. B. aus „Bewegung verfolgen“) verschieben den Text
    const kt = c.keyframes?.length ? transformAt(c, r.local) : { x: s.x, y: s.y, scale: 1, rotation: 0, opacity: 1 };
    this.setBlend('normal');
    this.drawLayer(e.tex, this.W, this.H, {
      fit: 'full', zoom: 1, scale: anim.scale * kt.scale, rot: anim.rot + (kt.rotation * Math.PI) / 180, ox: anim.dx + kt.x - s.x, oy: anim.dy + kt.y - s.y, pivot: [kt.x, kt.y], recenter: false, opacity: anim.opacity * visualFade(r) * kt.opacity,
    });
  }

  private hexToRgb(hex: string): [number, number, number] {
    const m = hex.replace('#', '');
    const n = parseInt(m.length === 3 ? m.split('').map((x) => x + x).join('') : m, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  /** Videos für Wiedergabe/Standbild synchronisieren */
  syncVideos(d: ProjectData, t: number, mode: Mode) {
    const fr = resolveFrame(d, t);
    const active = new Map<string, VisualRef>();
    const add = (r?: VisualRef) => { if (r && getAsset(r.clip.assetId)?.kind === 'video') active.set(r.clip.id, r); };
    add(fr.main?.a); add(fr.main?.b); fr.overlays.forEach(add);
    for (const r of active.values()) {
      const v = getVideo(r.clip, this.originals);
      if (!v) continue;
      const el = v.el;
      if (mode === 'play' && (r.clip.reverse || r.clip.freeze)) {
        // Rückwärts/Standbild: Video-Elemente können nicht rückwärts spielen → Bild für Bild suchen
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - r.srcTime) > 1 / 30 && !el.seeking) el.currentTime = r.srcTime;
      } else if (mode === 'play') {
        el.playbackRate = Math.max(0.0625, Math.min(16, rateAt(r.clip, r.progress)));
        if (Math.abs(el.currentTime - r.srcTime) > 0.25) el.currentTime = r.srcTime;
        if (el.paused) el.play().catch(() => {});
      } else if (mode === 'still') {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - r.srcTime) > 0.01) el.currentTime = r.srcTime;
      }
    }
    // Nächste Clips vorbereiten (Pre-Roll), damit sie beim Schnitt sofort da sind
    if (mode === 'play') {
      const soon = resolveFrame(d, t + 0.6);
      for (const r of [soon.main?.a, soon.main?.b, ...soon.overlays]) {
        if (!r || active.has(r.clip.id) || getAsset(r.clip.assetId)?.kind !== 'video') continue;
        const v = getVideo(r.clip, this.originals);
        if (v && v.el.paused && Math.abs(v.el.currentTime - r.srcTime) > 0.3) v.el.currentTime = r.srcTime;
      }
    }
    pauseAllVideos(new Set(active.keys()));
  }

  /** Für Export: alle Quellen dieses Frames exakt laden */
  async prepareExact(d: ProjectData, t: number) {
    const fr = resolveFrame(d, t);
    const refs = [fr.main?.a, fr.main?.b, ...fr.overlays].filter(Boolean) as VisualRef[];
    await Promise.all(
      refs.map(async (r) => {
        const a = getAsset(r.clip.assetId);
        if (!a) return;
        if (a.kind === 'image') await imageReady(a.id);
        else if (a.kind === 'video') { const v = getVideo(r.clip, this.originals); if (v) await seekExact(v, r.srcTime); }
      }),
    );
    const mask = fr.main?.type === 'luma' ? fr.main.b?.clip.transitionIn?.mask : undefined;
    if (mask) await imageReady(mask);
    if (refs.some((r) => r.clip.cutout)) await this.prepareMattes(refs);
  }

  render(d: ProjectData, t: number, noTap = false) {
    if (this.lost) return;
    const gl = this.gl;
    const fr = resolveFrame(d, t);
    const [br, bg, bb] = this.hexToRgb(d.background || '#000000');
    // Mit Effekt-Ebene: Video + Overlays zuerst in ein Zwischenbild, dann Effekte darauf
    const scene: WebGLFramebuffer | null = fr.adjust.length ? this.fbC.fb : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(br, bg, bb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (fr.main?.b && fr.main.type) {
      // Übergang: A und B in eigene Framebuffer, dann mischen
      for (const [target, r] of [[this.fbA, fr.main.a], [this.fbB, fr.main.b]] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
        gl.viewport(0, 0, this.W, this.H);
        gl.clearColor(br, bg, bb, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.drawVisual(r, t);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
      gl.viewport(0, 0, this.W, this.H);
      const T = this.trans;
      gl.useProgram(T.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbA.tex);
      gl.uniform1i(T.u.uA, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fbB.tex);
      gl.uniform1i(T.u.uB, 1);
      gl.uniform1f(T.u.uP, fr.main.p ?? 0);
      gl.uniform1i(T.u.uType, TRANSITION_INDEX[fr.main.type as keyof typeof TRANSITION_INDEX] ?? 0);
      gl.uniform1f(T.u.uSeed, 1.234);
      gl.uniform2f(T.u.uRes, this.W, this.H);
      this.bindLumaMask(fr.main.type === 'luma' ? fr.main.b?.clip.transitionIn : undefined);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.activeTexture(gl.TEXTURE0);
    } else if (fr.main) {
      this.drawVisual(fr.main.a, t);
    }
    for (const r of fr.overlays) {
      this.setBlend(r.clip.blend ?? 'screen');
      this.drawVisual(r, t);
    }
    if (fr.adjust.length) this.applyAdjust(fr.adjust, t);
    for (const r of fr.texts) this.drawTextClip(r);
    if (!noTap) this.sendTap();
    gl.flush();
  }

  /**
   * Effekt-Ebenen: Zwischenbild (fbC) Ebene für Ebene bearbeiten. Jede Ebene zeichnet erst das unveränderte Bild
   * und darüber das bearbeitete mit ihrer Deckkraft (Stärke + Ein-/Ausblenden). Die letzte schreibt auf den Bildschirm.
   */
  private applyAdjust(list: VisualRef[], t: number) {
    const gl = this.gl;
    let src = this.fbC, dst = this.fbD;
    list.forEach((r, i) => {
      const last = i === list.length - 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : dst.fb);
      gl.viewport(0, 0, this.W, this.H);
      gl.disable(gl.BLEND);
      const base = { fit: 'full' as const, zoom: 1, ox: 0, oy: 0, flipY: true, recenter: false };
      this.drawLayer(src.tex, this.W, this.H, { ...base, opacity: 1 });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const c = activeColor(r.clip);
      this.drawLayer(src.tex, this.W, this.H, {
        ...base, opacity: visualFade(r),
        filter: clipFilter(c), grade: gradeAt(c.grade, r.local), lut: c.lut, lutMix: c.lutIntensity ?? 1, lut2: c.lut2, lut2Mix: c.lut2Intensity ?? 1,
        effect: c.effect ? EFFECT_INDEX[c.effect] ?? 0 : 0, fx: c.effectIntensity ?? 0.7, time: r.local * (c.effectSpeed ?? 1),
        seed: Math.floor(t * 24) * 0.37,
      });
      [src, dst] = [dst, src];
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Galerie-Vorschau: ein Bild (oder zwei für Übergänge) mit Filter/Effekt/Übergang zeichnen */
  previewSample(a: TexImageSource & { width: number; height: number }, opts: { filter?: string; lut?: string; effect?: string; fx?: number; time: number; transition?: string; mask?: TexImageSource; softness?: number; p?: number; b?: TexImageSource & { width: number; height: number } }) {
    if (this.lost) return;
    const gl = this.gl;
    const up = (src: TexImageSource, key: string) => {
      let e = this.imgTex.get(key);
      if (!e) { const tex = this.newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); e = { tex, w: (src as any).width, h: (src as any).height }; this.imgTex.set(key, e); }
      return e;
    };
    const ta = up(a, '__sampleA');
    const layer = (t: { tex: WebGLTexture; w: number; h: number }) => this.drawLayer(t.tex, t.w, t.h, {
      fit: 'cover', zoom: 1, ox: 0, oy: 0, opacity: 1, recenter: true,
      filter: opts.filter && opts.filter !== 'none' ? filterParams(opts.filter, 1) : undefined,
      effect: opts.effect ? EFFECT_INDEX[opts.effect] ?? 0 : 0, fx: opts.fx ?? 0.8, time: opts.time, seed: Math.floor(opts.time * 24) * 0.37,
      lut: opts.lut, lutMix: 1,
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (opts.transition && opts.b) {
      const tb = up(opts.b, '__sampleB');
      for (const [target, t] of [[this.fbA, ta], [this.fbB, tb]] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, this.W, this.H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); layer(t);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.W, this.H);
      const T = this.trans;
      gl.useProgram(T.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.fbA.tex); gl.uniform1i(T.u.uA, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.fbB.tex); gl.uniform1i(T.u.uB, 1);
      gl.uniform1f(T.u.uP, opts.p ?? 0.5);
      gl.uniform1i(T.u.uType, TRANSITION_INDEX[opts.transition as keyof typeof TRANSITION_INDEX] ?? 0);
      gl.uniform1f(T.u.uSeed, 1.234);
      gl.uniform2f(T.u.uRes, this.W, this.H);
      if (opts.transition === 'luma' && opts.mask) {
        const mt = up(opts.mask, '__sampleMask');
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mt.tex);
        gl.uniform1i(T.u.uMask, 2); gl.uniform1f(T.u.uSoft, opts.softness ?? 0.08); gl.uniform1i(T.u.uInvert, 0); gl.uniform1i(T.u.uType, 99);
      } else { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.blankTex()); gl.uniform1i(T.u.uMask, 2); }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.activeTexture(gl.TEXTURE0);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    layer(ta);
  }

  /** Texturen für Clips freigeben, die nicht mehr existieren */
  gc(d: ProjectData) {
    const ids = new Set(d.clips.map((c) => c.id));
    const gl = this.gl;
    for (const [id, tex] of this.vidTex) if (!ids.has(id)) { gl.deleteTexture(tex); this.vidTex.delete(id); }
    for (const [id, e] of this.textTex) if (!ids.has(id)) { gl.deleteTexture(e.tex); this.textTex.delete(id); }
  }

  destroy() {
    (this.gl.getExtension('WEBGL_lose_context') as any)?.loseContext();
  }
}
