// Hook PostToolUse di Claude Code (Edit, Write, MultiEdit): eslint sul solo file appena modificato, con l'esito
// restituito all'agente. Solo .ts e .tsx del progetto, gli unici file con regole in eslint.config.js.
// - errori: esce con 2 e li scrive su stderr (l'agente li riceve; la modifica è già fatta, va corretta);
// - solo avvisi: li passa all'agente come contesto, senza bloccare;
// - nessun problema, file escluso o ignorato da eslint: nessun messaggio.
// Niente --fix: i file non cambiano alle spalle dell'agente. Il progetto non usa Prettier, quindi niente formattazione.
// Tempo: circa mezzo secondo per file (avvio di eslint compreso). Test: lint-edited-file.test.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LINTED_EXTENSIONS = /\.(ts|tsx)$/;
const MAX_REPORTED_MESSAGES = 30;
const countLabel = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

/** Percorso relativo al progetto del file da controllare, oppure null se il file non va controllato. */
export function fileToLint(toolName, toolInput, { cwd, projectDir }) {
  if (!['Edit', 'Write', 'MultiEdit'].includes(toolName)) return null;
  const path = toolInput?.file_path;
  if (typeof path !== 'string' || !LINTED_EXTENSIONS.test(path)) return null;
  const relativePath = relative(projectDir, isAbsolute(path) ? path : resolve(cwd, path));
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) return null;
  if (relativePath.split(/[/\\]/).includes('node_modules')) return null;
  return relativePath;
}

/** Riassunto dell'output JSON di eslint: { errorCount, warningCount, text }. */
export function summarizeLintResults(results, relativePath) {
  const messages = results.flatMap((result) => result.messages ?? []);
  const errorCount = messages.filter((message) => message.severity === 2).length;
  const warningCount = messages.filter((message) => message.severity === 1).length;
  const lines = messages.slice(0, MAX_REPORTED_MESSAGES).map((message) => {
    const kind = message.severity === 2 ? 'errore' : 'avviso';
    return `  ${relativePath}:${message.line ?? 0}:${message.column ?? 0}  ${kind}  ${message.message}${message.ruleId ? `  (${message.ruleId})` : ''}`;
  });
  if (messages.length > MAX_REPORTED_MESSAGES) lines.push(`  … e altri ${messages.length - MAX_REPORTED_MESSAGES}`);
  return { errorCount, warningCount, text: lines.join('\n') };
}

function runEslint(relativePath, projectDir) {
  // eslint.js con node (non node_modules/.bin/eslint): funziona uguale su Linux e su Windows.
  const eslintBin = join(projectDir, 'node_modules', 'eslint', 'bin', 'eslint.js');
  if (!existsSync(eslintBin)) return { missing: true };
  const result = spawnSync(process.execPath, [eslintBin, '--no-warn-ignored', '--format', 'json', relativePath], {
    cwd: projectDir,
    encoding: 'utf8',
    timeout: 25_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  try {
    return { results: JSON.parse(result.stdout) };
  } catch {
    return { failure: (result.stderr || result.error?.message || 'eslint non ha risposto').trim().slice(0, 2000) };
  }
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const projectDir = process.env.CLAUDE_PROJECT_DIR || cwd;
  const relativePath = fileToLint(input.tool_name, input.tool_input, { cwd, projectDir });
  if (!relativePath || !existsSync(join(projectDir, relativePath))) process.exit(0);

  const started = performance.now();
  const outcome = runEslint(relativePath, projectDir);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const addContext = (text) => {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }));
    process.exit(0);
  };
  if (outcome.missing) addContext('Lint del file saltato: eslint non è installato (npm ci).');
  if (outcome.failure) addContext(`Lint di ${relativePath} non riuscito (${seconds} s): ${outcome.failure}`);

  const { errorCount, warningCount, text } = summarizeLintResults(outcome.results, relativePath);
  if (errorCount) {
    process.stderr.write(`eslint su ${relativePath} (${seconds} s): ${countLabel(errorCount, 'errore', 'errori')}, ${countLabel(warningCount, 'avviso', 'avvisi')}. La modifica è già fatta: correggi il file.\n${text}\n`);
    process.exit(2);
  }
  if (warningCount) addContext(`eslint su ${relativePath} (${seconds} s): ${countLabel(warningCount, 'avviso', 'avvisi')}.\n${text}`);
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
export const HOOK_PATH = fileURLToPath(import.meta.url);
