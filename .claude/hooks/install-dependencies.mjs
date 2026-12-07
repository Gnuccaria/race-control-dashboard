// Hook SessionStart di Claude Code: ogni sessione parte con le dipendenze installate, sempre come nella CI
// (`npm ci --ignore-scripts`), nella radice e in server/.
// - Installa solo se serve: node_modules mancante o senza pacchetti, lockfile interno di npm (node_modules/.package-lock.json,
//   scritto a fine installazione) mancante, oppure package-lock.json modificato dopo l'ultima installazione.
//   Se è tutto aggiornato fa solo qualche stat: pochi millisecondi.
// - Una riga per cartella, sia alla persona (systemMessage) sia all'agente (additionalContext).
// - Esce sempre con 0: un errore di installazione non blocca la sessione, ma è segnalato con «ERRORE».
// Nell'ambiente cloud gira insieme all'hook SessionStart dell'ambiente (avviso sullo script di setup), senza interferenze.
// Test: install-dependencies.test.mjs.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Stessi flag della CI: senza --ignore-scripts gli script di installazione dei pacchetti girerebbero. */
export const NPM_CI_ARGS = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];
export const INSTALL_COMMAND_HINT = 'npm ci --ignore-scripts --no-audit --no-fund (radice) e npm ci --ignore-scripts --prefix server --no-audit --no-fund';
export const PROJECT_FOLDERS = [
  { label: 'radice', path: '.' },
  { label: 'server/', path: 'server' },
];
const NPM_CI_TIMEOUT_MS = 90_000;
const MAX_ERROR_LINES = 8;

function modifiedAt(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Vero se node_modules non esiste o non contiene pacchetti (la usa anche l'hook di fine lavoro). Le voci nascoste non
 * contano: .cache (la crea l'hook di fine lavoro anche senza dipendenze) e .package-lock.json non sono pacchetti.
 */
export function dependenciesMissing(dir) {
  try {
    return readdirSync(join(dir, 'node_modules')).every((name) => name.startsWith('.'));
  } catch {
    return true;
  }
}

/** Perché installare in questa cartella, o null se le dipendenze sono aggiornate. */
export function installReason(dir) {
  if (dependenciesMissing(dir)) return 'node_modules mancante';
  const installedAt = modifiedAt(join(dir, 'node_modules', '.package-lock.json'));
  if (installedAt === null) return 'installazione incompleta';
  const lockAt = modifiedAt(join(dir, 'package-lock.json'));
  if (lockAt !== null && lockAt > installedAt) return 'package-lock.json cambiato';
  return null;
}

function runNpmCi(dir) {
  const started = performance.now();
  // Su Windows npm è npm.cmd e va avviato tramite la shell. Lì, allo scadere del timeout, si chiude la shell ma npm può
  // restare acceso e finire da solo: caso raro (oggi l'installazione dura circa 10 s), segnalato come errore.
  const result = spawnSync('npm', NPM_CI_ARGS, { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32', timeout: NPM_CI_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 });
  const timedOut = result.error?.code === 'ETIMEDOUT';
  return {
    ok: result.status === 0 && !result.error,
    output: timedOut ? `interrotto dopo ${NPM_CI_TIMEOUT_MS / 1000} s` : `${result.stderr ?? ''}\n${result.stdout ?? ''}${result.error ? `\n${result.error.message}` : ''}`,
    seconds: (performance.now() - started) / 1000,
  };
}

const lastLines = (text) => text.split(/\r?\n/).filter((line) => line.trim()).slice(-MAX_ERROR_LINES).join(' | ');

/**
 * Decisione dell'hook, separata da stdin e processi per poterla provare.
 * Restituisce { exitCode, stdout } da riportare a Claude Code; exitCode è sempre 0.
 */
export function decideSessionStart({ projectDir, install = runNpmCi, folders = PROJECT_FOLDERS }) {
  const lines = [];
  let failed = false;
  for (const { label, path } of folders) {
    const dir = join(projectDir, path);
    const reason = installReason(dir);
    if (!reason) {
      lines.push(`Dipendenze ${label}: già aggiornate`);
      continue;
    }
    // Senza lock npm ci fallirebbe con un messaggio poco chiaro (o ENOENT se manca la cartella): meglio dirlo subito.
    if (modifiedAt(join(dir, 'package-lock.json')) === null) {
      failed = true;
      lines.push(`Dipendenze ${label}: ERRORE, ${dir} senza package-lock.json (npm ci non lanciato)`);
      continue;
    }
    const { ok, output, seconds } = install(dir);
    if (ok) {
      lines.push(`Dipendenze ${label}: installate (${reason}, ${seconds.toFixed(1)} s)`);
    } else {
      failed = true;
      lines.push(`Dipendenze ${label}: ERRORE di npm ci (${reason}): ${lastLines(output) || 'nessun messaggio'}`);
    }
  }
  if (failed) lines.push(`Installa a mano: ${INSTALL_COMMAND_HINT}. Finché mancano, typecheck e test danno falsi errori.`);
  const text = lines.join('\n');
  return { exitCode: 0, stdout: JSON.stringify({ systemMessage: text, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }) };
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    // input illeggibile: si usa la cartella corrente
  }
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const projectDir = process.env.CLAUDE_PROJECT_DIR || cwd;
  const { exitCode, stdout } = decideSessionStart({ projectDir });
  process.stdout.write(stdout);
  process.exit(exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
