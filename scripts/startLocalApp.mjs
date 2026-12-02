// `npm run desktop:dev:local`: avvia l'app in sviluppo collegata al server LOCALE (http://127.0.0.1:8787,
// `npm run server:dev` in un altro terminale) e al server Discord di prova.
//
// Dal file delle variabili del server legge solo le quattro chiavi degli ID Discord di prova (localAppEnv.mjs):
// il token del bot e il resto del file non arrivano mai all'app. Se un ID manca si ferma: niente ID veri.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildLocalAppEnv, LOCAL_SERVER_URL, missingIdsMessage, readLocalDiscordIds } from './localAppEnv.mjs';

const projectDirectory = join(dirname(fileURLToPath(import.meta.url)), '..');
const serverVarsPath = join(projectDirectory, 'server', '.dev.vars');

const { ids, missingKeys } = readLocalDiscordIds(existsSync(serverVarsPath) ? readFileSync(serverVarsPath, 'utf8') : '');
if (missingKeys.length > 0) {
  console.error(missingIdsMessage(missingKeys));
  process.exit(1);
}

// Solo un avviso: il server si può avviare anche dopo l'app.
try {
  const health = await fetch(`${LOCAL_SERVER_URL}/health`, { signal: AbortSignal.timeout(2000) });
  if (!health.ok) throw new Error(String(health.status));
} catch {
  console.warn(`⚠ Il server locale non risponde su ${LOCAL_SERVER_URL}: avvialo in un altro terminale con npm run server:dev\n`);
}

console.log(`App collegata al SERVER LOCALE: ${LOCAL_SERVER_URL} (Discord di prova, server ${ids.VITE_DISCORD_GUILD_ID})\n`);
// tauri.local.conf.json aggiunge, solo qui, il permesso HTTP verso il server locale.
const appProcess = spawnSync('npx', ['tauri', 'dev', '--config', 'src-tauri/tauri.local.conf.json'], {
  cwd: projectDirectory,
  stdio: 'inherit',
  // shell: true per trovare npx anche su Windows (npx.cmd).
  shell: true,
  env: buildLocalAppEnv(process.env, ids),
});
process.exit(appProcess.status ?? 1);
