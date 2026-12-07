// Hook Stop di Claude Code: a fine lavoro `npm run typecheck:all` (circa 8 s), mai `npm run check` (i test completi
// restano alla CI e all'agente prima della PR).
// - Gira solo se file .ts/.tsx, tsconfig*.json o package.json sono cambiati dall'ultimo typecheck riuscito
//   (impronta di percorso, dimensione e data di modifica, salvata in node_modules/.cache/claude-hooks/):
//   una risposta senza modifiche al codice non costa niente.
// - Dipendenze mancanti (node_modules assente o senza pacchetti nella radice o in server/): niente tsc, che darebbe falsi errori
//   di tipo; dice di installarle (di solito lo fa già l'hook SessionStart install-dependencies.mjs), una volta sola
//   finché il codice non cambia.
// - Typecheck rosso: esce con 2 e passa gli errori all'agente, che continua a correggere.
// - Contro i cicli infiniti usa `stop_hook_active` (il meccanismo di Claude Code): se l'agente è già stato fermato una
//   volta da un hook Stop, il typecheck si rifà ma non blocca più; se è ancora rosso avvisa la persona.
// Nell'ambiente cloud gira insieme all'hook Stop dell'ambiente (commit e push), che usa lo stesso meccanismo.
// Test: typecheck-on-stop.test.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dependenciesMissing, INSTALL_COMMAND_HINT, PROJECT_FOLDERS } from './install-dependencies.mjs';

const RELEVANT_FILE = /\.(ts|tsx)$|(^|\/)tsconfig[^/]*\.json$|(^|\/)package(-lock)?\.json$/;
const MAX_REPORTED_LINES = 25;
export const STATE_FILE = join('node_modules', '.cache', 'claude-hooks', 'typecheck-ok.txt');
// Nella stessa cartella di STATE_FILE: le voci nascoste di node_modules non contano come dipendenze installate.
const MISSING_STATE_NAME = 'dipendenze-mancanti.txt';

export const isRelevantFile = (path) => RELEVANT_FILE.test(path);

/** Impronta dei file che contano per i tipi; null se git non risponde (allora il typecheck gira sempre). */
export function typecheckFingerprint(projectDir) {
  let files;
  try {
    files = execFileSync('git', ['-C', projectDir, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 })
      .split('\n')
      .filter((path) => path && isRelevantFile(path))
      .sort();
  } catch {
    return null;
  }
  const hash = createHash('sha256');
  for (const path of files) {
    try {
      const { size, mtimeMs } = statSync(join(projectDir, path));
      hash.update(`${path}\0${size}\0${mtimeMs}\n`);
    } catch {
      hash.update(`${path}\0cancellato\n`);
    }
  }
  return hash.digest('hex');
}

/** Righe d'errore di tsc (`file(riga,colonna): error TS…`); se non ce ne sono, le ultime righe dell'output. */
export function extractTypeErrors(output) {
  const lines = output.split(/\r?\n/).filter((line) => line.trim());
  const errorLines = lines.filter((line) => /error TS\d+/.test(line));
  const chosen = errorLines.length ? errorLines : lines.slice(-MAX_REPORTED_LINES);
  const reported = chosen.slice(0, MAX_REPORTED_LINES);
  if (chosen.length > reported.length) reported.push(`… e altri ${chosen.length - reported.length} errori`);
  return { count: errorLines.length, text: reported.join('\n') };
}

function runTypecheck(projectDir) {
  const started = performance.now();
  // Su Windows npm è npm.cmd e va avviato tramite la shell.
  const result = spawnSync('npm', ['run', 'typecheck:all'], { cwd: projectDir, encoding: 'utf8', shell: process.platform === 'win32', timeout: 110_000, maxBuffer: 20 * 1024 * 1024 });
  return { ok: result.status === 0, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`, seconds: (performance.now() - started) / 1000 };
}

/**
 * Dipendenze mancanti: niente tsc (darebbe falsi errori di tipo). Blocca una volta sola per ogni versione del codice
 * (impronta salvata a parte, l'altra sparisce con node_modules): se npm ci non riesce, per esempio senza rete, le
 * risposte successive senza modifiche non vengono bloccate di nuovo.
 */
function reportMissingDependencies({ missing, current, stopHookActive, statePath }) {
  const message = `Dipendenze mancanti (${missing.join(', ')}): typecheck non eseguito, darebbe falsi errori di tipo. Esegui ${INSTALL_COMMAND_HINT}.`;
  let warned = null;
  try {
    warned = readFileSync(statePath, 'utf8').trim();
  } catch {
    // nessun avviso finora
  }
  if (current && current === warned) return { exitCode: 0, stderr: '', stdout: '' };
  if (current) {
    try {
      mkdirSync(dirname(statePath), { recursive: true });
      writeFileSync(statePath, `${current}\n`);
    } catch {
      // senza memoria dell'avviso si avvisa anche la prossima volta: nessun danno
    }
  }
  if (stopHookActive) return { exitCode: 0, stderr: '', stdout: JSON.stringify({ systemMessage: message }) };
  return { exitCode: 2, stderr: `${message}\n`, stdout: '' };
}

/**
 * Decisione dell'hook, separata da stdin, processi e file per poterla provare.
 * Restituisce { exitCode, stderr, stdout } da riportare a Claude Code.
 */
export function decideStop({ stopHookActive, projectDir, fingerprint = typecheckFingerprint, typecheck = runTypecheck, statePath = join(projectDir, STATE_FILE) }) {
  const current = fingerprint(projectDir);
  const missing = PROJECT_FOLDERS.filter(({ path }) => dependenciesMissing(join(projectDir, path))).map(({ label }) => label);
  if (missing.length) return reportMissingDependencies({ missing, current, stopHookActive, statePath: join(dirname(statePath), MISSING_STATE_NAME) });
  let saved = null;
  try {
    saved = readFileSync(statePath, 'utf8').trim();
  } catch {
    // nessun typecheck riuscito finora
  }
  if (current && current === saved) return { exitCode: 0, stderr: '', stdout: '' };

  const { ok, output, seconds } = typecheck(projectDir);
  if (ok) {
    if (current) {
      try {
        mkdirSync(dirname(statePath), { recursive: true });
        writeFileSync(statePath, `${current}\n`);
      } catch {
        // senza cache il typecheck girerà anche la prossima volta: nessun danno
      }
    }
    return { exitCode: 0, stderr: '', stdout: '' };
  }
  const { count, text } = extractTypeErrors(output);
  const summary = `npm run typecheck:all non è riuscito (${seconds.toFixed(1)} s${count ? `, ${count} ${count === 1 ? 'errore' : 'errori'}` : ''})`;
  if (stopHookActive) {
    // Già fermato una volta da un hook Stop: niente secondo blocco (eviterebbe il ciclo), ma la persona lo sa.
    return { exitCode: 0, stderr: '', stdout: JSON.stringify({ systemMessage: `${summary}: i tipi sono ancora rossi a fine lavoro.\n${text}` }) };
  }
  return { exitCode: 2, stderr: `${summary}. Correggi gli errori di tipo prima di chiudere il lavoro:\n${text}\n`, stdout: '' };
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    // input illeggibile: si procede come al primo arresto
  }
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const projectDir = process.env.CLAUDE_PROJECT_DIR || cwd;
  const { exitCode, stderr, stdout } = decideStop({ stopHookActive: input.stop_hook_active === true, projectDir });
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
export const HOOK_PATH = fileURLToPath(import.meta.url);
