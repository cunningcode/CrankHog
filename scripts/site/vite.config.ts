// Builds crankhog.app's live Home picture (scripts/site/home-scene) into a CrankHog-site checkout beside this repo:
//   npx vite build --config scripts/site/vite.config.ts
// SITE_OUT overrides where it goes.
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'

/** The app modules the Home picture reaches that only make sense inside the app, swapped for small stand-ins. */
const STUBS: Record<string, string> = {
  'stores/window-shown': 'window-shown.ts',
  'wardrobe/photo-head': 'photo-head.ts',
}
function stubs(): Plugin {
  return {
    name: 'crankhog-site-stubs',
    enforce: 'pre',
    resolveId(source) {
      for (const [end, file] of Object.entries(STUBS)) if (source.endsWith(end)) return resolve(__dirname, 'home-scene/stubs', file)
      return null
    },
  }
}

const repo = resolve(__dirname, '../..')
export default defineConfig({
  root: resolve(__dirname, 'home-scene'),
  base: './',
  publicDir: false,
  resolve: {
    alias: {
      '@core': resolve(repo, 'src/core'),
      '@shared': resolve(repo, 'src/shared'),
      '@renderer': resolve(repo, 'src/renderer/src'),
      '@cloud': resolve(repo, 'src/cloud'),
    },
  },
  define: { __CRANKHOG_WEB__: 'true', __CRANKHOG_VERSION__: '"site"', __CRANKHOG_CLOUD__: 'null' },
  plugins: [stubs(), react(), tailwindcss()],
  build: {
    outDir: process.env.SITE_OUT ?? resolve(repo, '../CrankHog-site/draftwork/live-home/home'),
    emptyOutDir: true,
  },
})
