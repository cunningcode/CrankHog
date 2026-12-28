import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefreshModule from 'eslint-plugin-react-refresh'
import globals from 'globals'

const reactRefresh = reactRefreshModule.default ?? reactRefreshModule

// Import boundaries are the backbone of the architecture:
//   src/core      pure TypeScript domain logic (runs in Node, renderer, main)
//   src/shared    pure contracts shared by main/preload/renderer
//   src/main      Electron main process (Node)
//   src/renderer  React UI (browser), talks to main only via window.crankhog
//   src/cloud     the Supabase client, shared by main (Mac) and the page (web, iPhone)
//   game/src      Hoggeymon, in its own private repository's checkouts only: core, cloud and renderer again, same rules
const NODE_BUILTINS = [
  'node:*', 'fs', 'fs/*', 'path', 'os', 'child_process', 'crypto', 'http', 'https', 'net',
  'url', 'util', 'stream', 'events', 'worker_threads', 'zlib', 'dgram', 'dns', 'tls',
]

export default defineConfig(
  {
    ignores: [
      'out/**', 'release/**', 'node_modules/**', 'coverage/**', 'test-results/**',
      'playwright-report/**', 'resources/**', '**/*.d.ts', '.claude/**',
      // the iPhone app's native project (its public/ holds a copy of the web build)
      'ios/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },
  {
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts', 'game/src/core/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['electron', 'electron/*', 'react', 'react-dom', 'react/*', 'dexie', '@renderer/*', '@main/*', ...NODE_BUILTINS],
          message: 'src/core and src/shared must stay pure TypeScript: no DOM, Node, Electron, React or Dexie.',
        }],
      }],
      'no-restricted-globals': ['error',
        'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB',
        'process', 'require', 'Buffer', '__dirname', '__filename', 'fetch', 'crypto',
      ],
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'game/*.{ts,tsx}', 'game/src/renderer/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, __CRANKHOG_WEB__: 'readonly' } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['electron', 'electron/*', '@main/*', ...NODE_BUILTINS],
          message: 'The renderer must not import Node or Electron. Call main through window.crankhog.',
        }],
      }],
    },
  },
  // Pet battles and the walking world under them stand on their own: the campaign is built on them, never the other way
  // round, so either can ship without it. Each repeats its folder's own rule above, which it would otherwise replace.
  {
    files: ['game/src/core/battles/**/*.ts', 'game/src/core/world/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['electron', 'electron/*', 'react', 'react-dom', 'react/*', 'dexie', '@renderer/*', '@main/*', ...NODE_BUILTINS], message: 'src/core and src/shared must stay pure TypeScript: no DOM, Node, Electron, React or Dexie.' },
          { group: ['**/campaign', '**/campaign/**'], message: 'Pet battles never import the campaign, which is built on them.' },
        ],
      }],
    },
  },
  {
    files: ['game/src/renderer/battles/**/*.{ts,tsx}', 'game/src/renderer/features/battles/**/*.{ts,tsx}', 'game/src/renderer/features/world-art/**/*.{ts,js}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['electron', 'electron/*', '@main/*', ...NODE_BUILTINS], message: 'The renderer must not import Node or Electron. Call main through window.crankhog.' },
          { group: ['**/campaign', '**/campaign/**', '**/pokehog/**'], message: 'Pet battles never import the campaign, which is built on them.' },
        ],
      }],
    },
  },
  {
    files: ['src/cloud/**/*.ts', 'game/src/cloud/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['electron', 'electron/*', 'react', 'react-dom', 'react/*', 'dexie', '@renderer/*', '@main/*', ...NODE_BUILTINS],
          message: 'src/cloud runs in main and in the page: no Node, Electron, React or Dexie.',
        }],
      }],
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'sessionStorage', 'indexedDB', 'process', 'require', 'Buffer', '__dirname', '__filename'],
    },
  },
  {
    files: ['src/renderer/web-public/**/*.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['react', 'react-dom', 'react/*', 'dexie', '@renderer/*'],
          message: 'Main/preload must not import renderer code.',
        }],
      }],
    },
  },
  {
    files: ['tests/**/*.ts', 'scripts/**/*.{ts,mjs}', 'game/scripts/**/*.mjs', '*.config.{ts,mts,mjs}', '**/*.test.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
)
