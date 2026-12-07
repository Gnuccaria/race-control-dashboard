/// <reference types="vitest/config" />
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import {
  assertInstallerServerUrl,
  assertServerAllowedByCapability,
  findMissingLocalDiscordIdKeys,
  type HttpCapability,
  isLocalAddress,
  missingLocalDiscordIdsMessage,
} from './src/config/appServerMode.ts';

/** Impostato dalla CLI di Tauri solo per lo sviluppo su dispositivi esterni. */
const tauriDevHost = process.env.TAURI_DEV_HOST;
const isTauriDebugBuild = Boolean(process.env.TAURI_ENV_DEBUG);

/**
 * Indirizzo del server a cui si collega l'app:
 * - se VITE_CREW_API_URL è già nell'ambiente, quello: lo impostano gli script di avvio, cioè
 *   `npm run desktop:dev:local` (server locale, http://127.0.0.1:8787) e `npm run desktop:dev:online`;
 * - altrimenti quello su Cloudflare, da .env.production: installer (`npm run build`) e `npm run dev`.
 * Nei test non serve (le chiamate sono simulate).
 */
function resolveServerUrl(mode: string): string | undefined {
  const serverUrl =
    process.env.VITE_CREW_API_URL?.trim() ||
    loadEnv('production', fileURLToPath(new URL('.', import.meta.url)), 'VITE_').VITE_CREW_API_URL;
  if (!serverUrl && mode !== 'test') {
    throw new Error(
      "Manca l'indirizzo del server online: crea nella cartella principale il file .env.production con la riga\n" +
        'VITE_CREW_API_URL=https://race-control-api.<tuo-sottodominio>.workers.dev',
    );
  }
  return serverUrl;
}

/** Capability HTTP dell'installer: gli indirizzi consentiti si leggono da qui, non da una copia. */
function readHttpCapability(): HttpCapability {
  // Percorso dalla stringa di import.meta.url: nei test in jsdom new URL(…) non è un URL che Node accetta.
  const capabilityPath = join(dirname(fileURLToPath(import.meta.url)), 'src-tauri/capabilities/default.json');
  return JSON.parse(readFileSync(capabilityPath, 'utf8'));
}

export default defineConfig(({ command, mode }) => {
  const serverUrl = resolveServerUrl(mode);
  // Installer: mai verso un server su questo computer.
  if (command === 'build') assertInstallerServerUrl(serverUrl);
  // Server non locale (installer, npm run dev, desktop:dev:online): deve essere quello della capability HTTP.
  // Con il server locale vale tauri.local.conf.json; nei test (mode 'test') le chiamate sono simulate.
  if (serverUrl && mode !== 'test' && !isLocalAddress(serverUrl)) assertServerAllowedByCapability(serverUrl, readHttpCapability());
  // Server locale: senza gli ID del server Discord di prova ci si ferma qui, prima che l'app parta.
  const missingDiscordIdKeys = findMissingLocalDiscordIdKeys(process.env);
  if (missingDiscordIdKeys.length > 0) throw new Error(missingLocalDiscordIdsMessage(missingDiscordIdKeys));
  return {
    define: serverUrl ? { 'import.meta.env.VITE_CREW_API_URL': JSON.stringify(serverUrl) } : {},
    // Vite 8 + @vitejs/plugin-react v6 (Oxc). Il React Compiler gira tramite
    // @rolldown/plugin-babel e applica in automatico la memoizzazione.
    plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
    resolve: {
      // Vite 8 legge direttamente i "paths" di tsconfig (alias @/ → src/).
      tsconfigPaths: true,
    },
    // Non cancella il terminale: gli errori di compilazione Rust restano visibili.
    clearScreen: false,
    server: {
      // Deve coincidere con build.devUrl in src-tauri/tauri.conf.json.
      port: 5173,
      // Tauri si aspetta una porta fissa: meglio fallire che cambiarla in silenzio.
      strictPort: true,
      host: tauriDevHost ?? false,
      hmr: tauriDevHost ? { protocol: 'ws', host: tauriDevHost, port: 1421 } : undefined,
      watch: {
        ignored: ['**/src-tauri/**'],
      },
    },
    envPrefix: ['VITE_', 'TAURI_ENV_*'],
    build: {
      // Tauri usa WebView2 (Chromium) su Windows e WebKit su macOS e Linux.
      target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
      minify: !isTauriDebugBuild,
      sourcemap: isTauriDebugBuild,
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: { modules: { classNameStrategy: 'non-scoped' } },
      restoreMocks: true,
      // Da Vitest 3 restoreMocks non azzera più le chiamate dei mock di vi.mock: le azzera clearMocks.
      clearMocks: true,
      // Il primo test di ogni file carica tutta l'app: con i file in parallelo 5 secondi a volte non bastano.
      testTimeout: 15_000,
      // I test del server girano con la loro configurazione (cd server && npm run test:run): usano node:sqlite.
      // Anche quelli di shared/ girano solo lì, in Node: non usano il DOM né setup.ts e il server è l'autorità
      // sulle regole. Qui in jsdom sarebbero solo un doppione. Tutti insieme: npm run test:all.
      exclude: ['**/node_modules/**', 'server/**', 'shared/**', 'src-tauri/**'],
    },
  };
});
