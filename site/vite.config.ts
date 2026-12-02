import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const fromProject = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
/**
 * Server da cui il sito in sviluppo legge le API pubbliche (/public/…):
 * - `npm run site:dev`: quello su Cloudflare, con le gare vere, all'indirizzo di .env.production (lo stesso dell'app);
 * - `npm run site:dev:local` (`--mode local-server`): il server locale di `npm run server:dev`, http://127.0.0.1:8787,
 *   oppure l'indirizzo in LOCAL_SERVER_URL. Senza prefisso VITE_ apposta: serve solo al proxy, non entra nel sito.
 */
function resolveApiTarget(mode: string): string {
  if (mode === 'local-server') return process.env.LOCAL_SERVER_URL?.trim() || 'http://127.0.0.1:8787';
  const onlineServerUrl = loadEnv('production', fromProject(''), 'VITE_').VITE_CREW_API_URL;
  if (!onlineServerUrl) {
    throw new Error(
      'Manca l\'indirizzo del server online: crea nella cartella principale il file .env.production con la riga\n' +
        'VITE_CREW_API_URL=https://race-control-api.<tuo-sottodominio>.workers.dev',
    );
  }
  return onlineServerUrl;
}

/**
 * Sito pubblico dei risultati. Riusa componenti, stili e testi dell'app (alias @ e @shared) e legge
 * i dati dalle API pubbliche del server. In produzione il sito è servito dallo stesso server, quindi
 * stesso indirizzo; in sviluppo Vite inoltra le richieste /public al server scelto sopra.
 */
export default defineConfig(({ command, mode }) => {
  // La build non chiama il server: l'indirizzo serve solo a site:dev, site:dev:local e site:preview.
  const apiTarget = command === 'build' ? undefined : resolveApiTarget(mode);
  if (apiTarget && command === 'serve') console.info(`\nSito collegato al server: ${apiTarget}${mode === 'local-server' ? ' (SERVER LOCALE)' : ' (PRODUZIONE, dati reali)'}\n`);
  const publicApiProxy = apiTarget ? { '/public': { target: apiTarget, changeOrigin: true } } : undefined;
  return {
    root: fromProject('site'),
    plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
    resolve: {
      alias: {
        '@site': fromProject('site/src'),
        '@shared': fromProject('shared'),
        '@': fromProject('src'),
      },
    },
    server: { port: 5174, proxy: publicApiProxy },
    preview: { port: 5174, proxy: publicApiProxy },
    build: {
      outDir: fromProject('site/dist'),
      emptyOutDir: true,
      target: 'es2022',
    },
  };
});
