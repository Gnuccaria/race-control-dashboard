// `npm run desktop:dev:online`: avvia l'app in sviluppo collegata al server su Cloudflare, cioè ai DATI VERI,
// senza server locale. L'indirizzo è quello di .env.production (lo stesso dell'installer), così è scritto in
// un solo posto. Gli ID Discord sono quelli del server vero (predefiniti di src/config/appServerMode.ts):
// eventuali VITE_* e DISCORD_* del terminale vengono tolti (localAppEnv.mjs).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildOnlineAppEnv } from './localAppEnv.mjs';

const projectDirectory = join(dirname(fileURLToPath(import.meta.url)), '..');
const productionEnvPath = join(projectDirectory, '.env.production');

const onlineServerUrl = existsSync(productionEnvPath)
  ? /^\s*VITE_CREW_API_URL\s*=\s*(\S+)\s*$/m.exec(readFileSync(productionEnvPath, 'utf8'))?.[1]
  : undefined;

if (!onlineServerUrl) {
  console.error(
    '\n✖ Manca l’indirizzo del server online.\n' +
      '  Crea nella cartella principale il file .env.production con la riga:\n' +
      '  VITE_CREW_API_URL=https://race-control-api.<tuo-sottodominio>.workers.dev\n',
  );
  process.exit(1);
}

console.log(`⚠ App collegata al server di PRODUZIONE (dati reali): ${onlineServerUrl}\n`);
const appProcess = spawnSync('npx', ['tauri', 'dev'], {
  cwd: projectDirectory,
  stdio: 'inherit',
  shell: true,
  env: buildOnlineAppEnv(process.env, onlineServerUrl),
});
process.exit(appProcess.status ?? 1);
