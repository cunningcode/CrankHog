import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { gameDir } from './scripts/game-dir'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@shared': r('./src/shared'),
      '@renderer': r('./src/renderer/src'),
      '@cloud': r('./src/cloud'),
      '@game': gameDir(r('.')),
    },
  },
  define: { __CRANKHOG_WEB__: 'false', __CRANKHOG_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'core',
          environment: 'node',
          include: ['src/core/**/*.test.ts', 'src/shared/**/*.test.ts', 'game/src/core/**/*.test.ts', 'tests/sim/**/*.test.ts', 'tests/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'main',
          environment: 'node',
          include: ['src/main/**/*.test.ts', 'src/cloud/**/*.test.ts', 'game/src/cloud/**/*.test.ts', 'src/game-absent/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'happy-dom',
          // a frame (Strava's route card) is never fetched: no test reaches the network
          environmentOptions: { happyDOM: { settings: { disableIframePageLoading: true } } },
          include: ['src/renderer/**/*.test.{ts,tsx}', 'game/src/renderer/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
})
