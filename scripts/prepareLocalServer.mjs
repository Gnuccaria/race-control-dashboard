// Prepara il server LOCALE prima di `npm run server:dev` e `npm run seed:local`:
// 1. se il sito non è mai stato compilato, crea una pagina segnaposto (ensureSiteBuild.mjs): senza, wrangler non parte;
// 2. se mancano le dipendenze del server (prima volta, o progetto appena estratto) le installa;
// 3. applica al database D1 locale (server/wrangler.local.jsonc) le migrazioni non ancora applicate.
//    Se sono già tutte applicate non fa nulla. Non tocca mai il database online: `--local` e la configurazione
//    locale, il cui database ha un ID finto che su Cloudflare non esiste.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import './ensureSiteBuild.mjs';

const serverDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'server');

function runInServer(description, command, commandArguments) {
  console.log(description);
  const result = spawnSync(command, commandArguments, {
    cwd: serverDirectory,
    stdio: 'inherit',
    // shell: true per trovare npm/npx anche su Windows (npm.cmd).
    shell: true,
    // CI=true: wrangler non chiede conferme (qui nessuno potrebbe rispondere).
    env: { ...process.env, CI: 'true' },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!existsSync(join(serverDirectory, 'node_modules'))) {
  runInServer('Prima installazione delle dipendenze del server…', 'npm', ['install']);
}

runInServer('Aggiornamento del database locale…', 'npx', [
  'wrangler',
  'd1',
  'migrations',
  'apply',
  'race-control',
  '--local',
  '--config',
  'wrangler.local.jsonc',
]);
