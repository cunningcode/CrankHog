import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { gameDir } from './scripts/game-dir'
import pkg from './package.json' with { type: 'json' }

const alias = {
  '@core': resolve(__dirname, 'src/core'),
  '@shared': resolve(__dirname, 'src/shared'),
  '@renderer': resolve(__dirname, 'src/renderer/src'),
  '@cloud': resolve(__dirname, 'src/cloud'),
  '@game': gameDir(__dirname),
}

// CrankHog's own Google app (src/main/integrations/google-app.ts), from CI
// secrets at build time. Without them, riders use their own Google app.
const googleApp =
  process.env.CRANKHOG_GOOGLE_CLIENT_ID && process.env.CRANKHOG_GOOGLE_CLIENT_SECRET
    ? { clientId: process.env.CRANKHOG_GOOGLE_CLIENT_ID, clientSecret: process.env.CRANKHOG_GOOGLE_CLIENT_SECRET }
    : null

// CrankHog's cloud project (src/main/cloud/config.ts): its URL and publishable
// key, from CI secrets or the release keychain. Without them, no Account tab.
const cloud =
  process.env.CRANKHOG_SUPABASE_URL && process.env.CRANKHOG_SUPABASE_KEY ? { url: process.env.CRANKHOG_SUPABASE_URL, key: process.env.CRANKHOG_SUPABASE_KEY } : null

export default defineConfig({
  main: {
    resolve: { alias },
    define: { __CRANKHOG_GOOGLE_APP__: JSON.stringify(googleApp), __CRANKHOG_CLOUD__: JSON.stringify(cloud) },
    build: {
      // Bundle main-process dependencies so the packaged app needs no
      // node_modules at all (electron-builder.yml excludes them). Native or
      // optional modules must be listed in `external`.
      externalizeDeps: false,
      rollupOptions: {
        // kokoro-worker: the natural voices' own process (src/main/voices). It loads
        // onnxruntime-node from Resources/kokoro-runtime at run time, never from the bundle.
        input: { index: resolve(__dirname, 'src/main/index.ts'), 'kokoro-worker': resolve(__dirname, 'src/main/voices/kokoro-worker.ts') },
        external: ['electron', 'bufferutil', 'utf-8-validate', 'onnxruntime-node'],
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    define: { __CRANKHOG_WEB__: 'false', __CRANKHOG_VERSION__: JSON.stringify(pkg.version) },
    plugins: [react(), tailwindcss()],
    server: { port: 5199, strictPort: true },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          minihud: resolve(__dirname, 'src/renderer/minihud.html'),
        },
      },
    },
  },
})
