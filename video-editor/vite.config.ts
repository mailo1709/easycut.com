import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import pkg from './package.json';

// Basis-Pfad: lokal/Vercel relativ, auf GitHub Pages z. B. /Flipper-/seacut/
const base = process.env.BASE_PATH || './';
let sha = (process.env.GITHUB_SHA || '').slice(0, 7);
try { if (!sha) sha = execSync('git rev-parse --short HEAD').toString().trim(); } catch { sha = 'dev'; }
const version = `${pkg.version}+${sha}`;
const buildDate = new Date().toISOString().slice(0, 16).replace('T', ' ');

// Personen-Freistellung (MediaPipe, Apache-2.0) als statische Dateien mitliefern → offline nutzbar
const MP = 'node_modules/@mediapipe/selfie_segmentation';
if (existsSync(MP)) {
  mkdirSync('public/mediapipe', { recursive: true });
  for (const f of ['selfie_segmentation.js', 'selfie_segmentation.binarypb', 'selfie_segmentation.tflite',
    'selfie_segmentation_solution_simd_wasm_bin.js', 'selfie_segmentation_solution_simd_wasm_bin.wasm', 'selfie_segmentation_solution_simd_wasm_bin.data',
    'selfie_segmentation_solution_wasm_bin.js', 'selfie_segmentation_solution_wasm_bin.wasm']) cpSync(`${MP}/${f}`, `public/mediapipe/${f}`);
}

export default defineConfig({
  plugins: [
    react(),
    // version.json: wird NICHT vorab gecacht → die App kann online nachsehen, ob es eine neuere Version gibt
    { name: 'version-json', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, date: buildDate }) }); } },
    VitePWA({
      // „prompt“: neue Version wird im Hintergrund geladen, aktiviert sich aber erst auf Knopfdruck
      registerType: 'prompt',
      injectRegister: false, // wir registrieren selbst (src/pwa.ts)
      includeAssets: ['icons/*.png', 'favicon.svg'],
      manifest: {
        name: 'easyCut – Offline Video Editor',
        short_name: 'easyCut',
        description: 'Offline-Video-Editor für TikTok-Storytelling mit Voiceover',
        lang: 'de',
        theme_color: '#121212',
        background_color: '#121212',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App-Shell inkl. ffmpeg.wasm (≈31 MB) und aller Fonts komplett vorab cachen
        globPatterns: ['**/*.{js,css,html,wasm,woff2,woff,png,svg,ico,webmanifest,tflite,binarypb,data}'],
        maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Erste Installation übernimmt die offene Seite sofort (Updates warten weiterhin auf „Neu laden“)
        clientsClaim: true,
        // Keine Runtime-Caching-Regeln: die App macht keine externen Anfragen.
        runtimeCaching: [],
      },
      devOptions: { enabled: false },
    }),
  ],
  base,
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
