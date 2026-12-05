// Regole dell'hook delle migrazioni (protect-migrations.mjs): le migrazioni già esistenti in server/migrations/
// non si modificano, non si spostano e non si cancellano; crearne di nuove resta permesso.
//
// Migrazione «esistente» = file .sql già presente su main (origin/main): forse è già applicato al database online.
// Una migrazione nata nel branch resta modificabile finché non è unita. L'elenco lo calcola l'hook e arriva qui
// come insieme di nomi di file (protectedNames).
//
// - Strumenti di modifica (Edit, Write, MultiEdit, NotebookEdit): si blocca se il percorso è una migrazione esistente.
// - Terminale (Bash): il comando viene scomposto con lo stesso parser dell'hook dei segreti. Una parola usata come
//   percorso «indica le migrazioni» se nomina una migrazione esistente, la cartella server/migrations o un nome con
//   caratteri jolly che ne trova una. Si blocca se la usa un comando che può scrivere; sono consentiti solo i comandi
//   di lettura (cat, head, ls, diff, git diff/log/show, …), git add e git commit, wrangler (crea migrazioni nuove e le
//   applica) e la sorgente di cp. Le redirezioni (> >> <) contano sempre; il testo (messaggi di commit, echo, testo
//   cercato da grep) mai. Il codice passato agli interpreti conta se nomina una migrazione esistente o la cartella.
// - Se il comando non si riesce a scomporre si blocca, come per i segreti.
//
// È una protezione a buona fede, non un confine di sicurezza: un comando che non nomina i file (git reset --hard,
// git stash, uno script che li apre al suo interno) può sfuggire; git li riporta comunque a una versione già salvata.
// Test: protect-migrations.test.mjs.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path';

import { classifyCommand, expandBraces, globToRegExp, parseShell, UnparsableCommandError } from './protect-secrets-rules.mjs';

export const MIGRATIONS_DIR = 'server/migrations';
const MAX_NESTING = 20;

/** Comandi che leggono soltanto: i loro argomenti non contano (le redirezioni sì). */
const READ_ONLY_COMMANDS = new Set([
  'cat', 'head', 'tail', 'less', 'more', 'wc', 'ls', 'diff', 'cmp', 'file', 'stat', 'sha256sum', 'sha1sum', 'md5sum',
  'grep', 'egrep', 'fgrep', 'rg', 'ag', 'tree', 'realpath', 'readlink', 'basename', 'dirname', 'test', '[',
  'cd', 'pushd', 'echo', 'printf', 'wrangler', 'vitest', 'tsc', 'eslint',
]);
/** Sottocomandi di git che non modificano i file della cartella di lavoro. */
const GIT_READ_ONLY = new Set(['diff', 'log', 'show', 'blame', 'status', 'ls-files', 'ls-tree', 'grep', 'cat-file', 'add', 'commit', 'rev-parse', 'shortlog', 'whatchanged', 'annotate']);
/** sed e awk leggono, salvo la modifica sul posto. */
const IN_PLACE_OPTION = /^(-[a-zA-Z]*i|--in-place|-i)/;

/** Azioni di find che modificano o eseguono: senza, find legge soltanto. */
const FIND_ACTIONS = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprintf', '-fls']);
/** Comandi che, su una cartella che contiene le migrazioni (`rm -rf server`, `mv server x`), le cancellano o le spostano. */
const RECURSIVE_REMOVERS = new Set(['rm', 'mv', 'rsync', 'find', 'rmdir', 'shred', 'unlink']);

const hasGlob = (text) => /[*?[]/.test(text);

/** Il nome (anche con caratteri jolly) indica una migrazione esistente? */
function nameMatchesProtected(name, protectedNames) {
  if (!hasGlob(name)) return protectedNames.has(name);
  const pattern = globToRegExp(name);
  for (const protectedName of protectedNames) if (pattern.test(protectedName)) return true;
  return false;
}

/** Vero se la parte di percorso indica la cartella delle migrazioni (`server/migrations`, `migrations/`, `./server/migr*`). */
function pathIsMigrationsDir(path, { cwd, projectDir }) {
  const trimmed = path.replace(/[/\\]+$/, '');
  if (!trimmed) return false;
  const lastSegment = trimmed.split(/[/\\]/).pop() ?? '';
  if (lastSegment === 'migrations' || (hasGlob(lastSegment) && globToRegExp(lastSegment).test('migrations'))) return true;
  return isMigrationsDir(isAbsolute(trimmed) ? trimmed : resolve(cwd, trimmed), { projectDir });
}

const isMigrationsDir = (absolutePath, { projectDir }) => normalize(absolutePath).replace(/[/\\]+$/, '') === resolve(projectDir, MIGRATIONS_DIR);

/** Vero se la parola, usata come percorso, indica una migrazione esistente o la cartella delle migrazioni. */
export function wordTouchesMigrations(word, context) {
  if (!word) return false;
  const pieces = new Set([word, ...word.split(/[=:,]/)].map((piece) => piece.replace(/^@/, '')));
  for (const piece of pieces) {
    for (const expanded of expandBraces(piece)) {
      if (pathIsMigrationsDir(expanded, context)) return true;
      const name = basename(expanded);
      if (!name || !nameMatchesProtected(name, context.protectedNames)) continue;
      // Nome scritto da solo: senza jolly basta (i nomi delle migrazioni sono unici); con i jolly (`*.sql`) conta solo
      // se la cartella corrente è quella delle migrazioni. Con una cartella davanti, deve essere quella delle migrazioni.
      const folder = dirname(expanded);
      if (folder === '.' ? !hasGlob(name) || isMigrationsDir(context.cwd, context) : pathIsMigrationsDir(folder, context)) return true;
    }
  }
  return false;
}

/** Vero se la parola indica una cartella che contiene server/migrations (`server`, `.`, la radice del progetto). */
function wordContainsMigrationsDir(word, context) {
  if (!word || word.startsWith('-')) return false;
  const migrationsDir = resolve(context.projectDir, MIGRATIONS_DIR);
  return expandBraces(word).some((expanded) => {
    const absolute = normalize(isAbsolute(expanded) ? expanded : resolve(context.cwd, expanded)).replace(/[/\\]+$/, '') || '/';
    if (hasGlob(expanded)) {
      // `serv*`, `*`: si prova il jolly sul primo pezzo del percorso delle migrazioni sotto la cartella indicata.
      const folder = dirname(absolute);
      if (!(migrationsDir + '/').startsWith(folder === '/' ? '/' : `${folder}/`)) return false;
      const nextSegment = migrationsDir.slice(folder === '/' ? 1 : folder.length + 1).split('/')[0];
      return globToRegExp(basename(absolute)).test(nextSegment);
    }
    return absolute === '/' || migrationsDir.startsWith(`${absolute}/`);
  });
}

/** Nel codice degli interpreti: una migrazione esistente o la cartella delle migrazioni nominata. */
export function codeTouchesMigrations(code, { protectedNames }) {
  if (/migrations(?=['"`/\\*]|$|\s)/.test(code)) return true;
  for (const name of protectedNames) if (code.includes(name)) return true;
  return false;
}

/** Nome del comando dopo i comandi che ne avviano un altro (sudo, env, npx, …), come in classifyCommand. */
function commandName(words) {
  const wrappers = new Set(['sudo', 'env', 'time', 'nice', 'nohup', 'command', 'exec', 'builtin', 'xargs', 'timeout', 'npx', 'stdbuf']);
  let index = 0;
  while (index < words.length && /^[A-Za-z_]\w*=/.test(words[index])) index++;
  while (index < words.length && wrappers.has(basename(words[index]))) {
    index++;
    while (index < words.length && words[index].startsWith('-')) index++;
    if (/^\d/.test(words[index] ?? '')) index++;
    while (index < words.length && /^[A-Za-z_]\w*=/.test(words[index])) index++;
  }
  return { name: basename(words[index] ?? ''), args: words.slice(index + 1) };
}

/** Il comando semplice può scrivere sugli argomenti? Per cp restituisce solo la destinazione da controllare. */
function writeTargets(command, items) {
  const { name, args } = commandName(command.words);
  const redirectItems = items.slice(0, command.redirects.length);
  const argumentItems = items.slice(command.redirects.length);
  if (name === 'git') {
    const subcommand = args.find((arg) => !arg.startsWith('-')) ?? '';
    return GIT_READ_ONLY.has(subcommand) ? redirectItems : items;
  }
  if (name === 'sed' || name === 'awk') return args.some((arg) => IN_PLACE_OPTION.test(arg)) ? items : redirectItems;
  if (name === 'find') return args.some((arg) => FIND_ACTIONS.has(arg)) ? items : redirectItems;
  if (READ_ONLY_COMMANDS.has(name)) return redirectItems;
  if (name === 'cp') {
    const paths = argumentItems.filter((item) => item.kind === 'path' && !item.value.startsWith('-'));
    return [...redirectItems, ...paths.slice(-1)];
  }
  return items;
}

/** Motivo del blocco per un comando di shell, oppure null. */
export function checkShellCommand(source, context, depth = 0) {
  if (depth > MAX_NESTING) throw new UnparsableCommandError('troppi livelli annidati');
  const { commands, substitutions } = parseShell(source);
  for (const substitution of substitutions) {
    const reason = checkShellCommand(substitution, context, depth + 1);
    if (reason) return reason;
  }
  // `cd x && …`: i comandi successivi girano nella nuova cartella (contesto copiato, quello del chiamante non cambia).
  context = { ...context };
  // `ls server/migrations/* | xargs rm`: i nomi arrivano dall'input e non si vedono. Se un'altra parte del comando
  // nomina le migrazioni, xargs con un comando che può scrivere si blocca.
  const namesMigrations = commands.some((command) =>
    classifyCommand(command).some(({ kind, value }) => kind === 'path' && (wordTouchesMigrations(value, context) || wordContainsMigrationsDir(value, context))),
  );
  for (const command of commands) {
    const { name, args } = commandName(command.words);
    if ((name === 'cd' || name === 'pushd') && args[0] && !args[0].startsWith('-')) {
      context.cwd = resolve(context.cwd, args[0].replace(/^~(?=$|\/)/, process.env.HOME ?? '~'));
    }
    const items = classifyCommand(command);
    const xargsIndex = command.words.findIndex((word) => basename(word) === 'xargs');
    if (namesMigrations && xargsIndex !== -1 && writeTargets({ words: command.words.slice(xargsIndex + 1), redirects: [] }, [{ kind: 'path', value: 'x' }]).length) {
      return 'xargs riceve i nomi delle migrazioni dall\'input e il comando avviato può modificarle';
    }
    const removesFolders = RECURSIVE_REMOVERS.has(name);
    for (const { kind, value } of writeTargets(command, items)) {
      if (kind !== 'path') continue;
      if (wordTouchesMigrations(value, context)) return `il comando può modificare una migrazione esistente (${value})`;
      if (removesFolders && wordContainsMigrationsDir(value, context)) return `il comando può cancellare o spostare la cartella delle migrazioni (${value})`;
    }
    for (const { kind, value } of items) {
      if (kind === 'code' && codeTouchesMigrations(value, context)) return "il codice passato all'interprete nomina le migrazioni";
      if (kind === 'shell') {
        const reason = checkShellCommand(value, context, depth + 1);
        if (reason) return reason;
      }
    }
  }
  return null;
}

/**
 * Motivo del blocco per una chiamata di strumento, oppure null.
 * context: { cwd, projectDir, protectedNames: Set<string> } (nomi dei file delle migrazioni esistenti).
 */
export function checkToolUse(toolName, toolInput, context) {
  if (toolName === 'Bash') {
    try {
      return checkShellCommand(String(toolInput.command ?? ''), context);
    } catch (error) {
      if (error instanceof UnparsableCommandError) {
        return `comando non analizzabile (${error.message}): per sicurezza è bloccato, riscrivilo in forma più semplice`;
      }
      throw error;
    }
  }
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(toolName)) return null;
  const path = toolInput.file_path ?? toolInput.notebook_path;
  if (typeof path !== 'string' || !path) return null;
  const absolute = normalize(isAbsolute(path) ? path : resolve(context.cwd, path));
  if (dirname(absolute) === resolve(context.projectDir, MIGRATIONS_DIR) && context.protectedNames.has(basename(absolute))) {
    return `${basename(absolute)} è una migrazione già esistente`;
  }
  return null;
}

/** Nomi dei file .sql delle migrazioni già su main (origin/main); senza git, tutti quelli della cartella. */
export function existingMigrationNames(projectDir) {
  const isSql = (name) => name.endsWith('.sql');
  try {
    const output = execFileSync('git', ['-C', projectDir, 'ls-tree', '--name-only', 'origin/main', '--', `${MIGRATIONS_DIR}/`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    const names = output.split('\n').map((line) => line.split('/').pop() ?? '').filter(isSql);
    if (names.length) return new Set(names);
  } catch {
    // si passa all'elenco dal disco
  }
  try {
    return new Set(readdirSync(join(projectDir, MIGRATIONS_DIR)).filter(isSql));
  } catch {
    return new Set();
  }
}
