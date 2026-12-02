/**
 * Riempie il database D1 LOCALE con i dati di esempio (vedi seedLocalData.ts), senza passare dall'accesso Discord.
 * Prima cancella tutto ciò che c'è nel database locale. Dalla cartella principale:
 *
 *   npm run seed:local
 *
 * Il database online non si può toccare: lo script si rifiuta di partire se non è sicuro che il bersaglio sia
 * quello locale (vedi localDatabaseGuard.ts). Canali e ruoli Discord degli equipaggi arrivano, se ci sono, da
 * server/.dev.vars (chiavi SEED_CREW_CHANNEL_IDS e SEED_CREW_ROLE_IDS): del file si leggono solo quelle due chiavi.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findLocalDatabaseProblems, LOCAL_CONFIG_FILE, localWranglerArguments } from './localDatabaseGuard';
import { buildSeedSql, readSeedDiscordIds } from './seedLocalData';

const serverDirectory = join(import.meta.dirname, '..');
const readIfExists = (fileName: string): string | null => {
  const path = join(serverDirectory, fileName);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
};

function exitWithError(message: string): never {
  console.error(`\n✖ ${message}\n`);
  // I tipi dei Workers ridefiniscono process: exit qui non risulta 'never'.
  return process.exit(1) as never;
}

const problems = findLocalDatabaseProblems({
  commandLineArguments: process.argv.slice(2),
  localConfigText: readIfExists(LOCAL_CONFIG_FILE),
  productionConfigText: readIfExists('wrangler.jsonc') ?? '{}',
});
if (problems.length > 0) exitWithError(`Dati di esempio NON scritti: questo script scrive solo nel database locale.\n  - ${problems.join('\n  - ')}`);

const { ids, problems: idProblems } = readSeedDiscordIds(readIfExists('.dev.vars'));
if (idProblems.length > 0) exitWithError(`Dati di esempio NON scritti: correggi server/.dev.vars.\n  - ${idProblems.join('\n  - ')}`);

const today = new Date().toISOString().slice(0, 10);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'race-control-seed-'));
const sqlFilePath = join(temporaryDirectory, 'seed.sql');
try {
  writeFileSync(sqlFilePath, buildSeedSql(today, ids));
  console.log('Scrittura dei dati di esempio nel database locale…');
  // shell: true per trovare npx anche su Windows (npx.cmd); il percorso del file è tra virgolette per gli spazi.
  const wranglerArguments = localWranglerArguments(`"${sqlFilePath}"`);
  const result = spawnSync('npx', wranglerArguments, { cwd: serverDirectory, shell: true, stdio: 'inherit', env: { ...process.env, CI: 'true' } });
  if (result.status !== 0) exitWithError('wrangler ha restituito un errore. Hai già avviato una volta `npm run server:dev` (crea il database locale)?');
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}

const linkedChannels = ids.channelIds.length;
console.log(
  `\n✔ Dati di esempio scritti nel database locale: 1 campionato, 6 equipaggi, 4 auto, 3 tracciati, 3 gare, 1 ticket.\n` +
    `  Equipaggi collegati a un canale Discord di prova: ${linkedChannels}; a un ruolo: ${ids.roleIds.length}.\n`,
);
