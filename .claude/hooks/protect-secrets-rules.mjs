// Regole dell'hook dei file segreti (protect-secrets.mjs): lettura e modifica bloccate, anche da terminale.
// File protetti: .env e .env.* (tranne .env.example), .dev.vars e .dev.vars.* (tranne .dev.vars.example), *.key.
//
// - Strumenti di lettura e modifica (Read, Edit, Write, …): si controlla il percorso; il contenuto scritto no.
// - Terminale (Bash): il comando viene scomposto come farebbe la shell (virgolette, $(…), backtick, heredoc,
//   redirezioni) e si controllano le parole usate come PERCORSI, anche con caratteri jolly e graffe. Le parole usate
//   come TESTO (messaggi di commit, argomenti di echo, testo cercato da grep, heredoc passati a cat) non contano;
//   i $(…) al loro interno sì, perché vengono eseguiti. Il CODICE passato agli interpreti (python -c, node -e,
//   heredoc a python o node) conta se nomina un file protetto come percorso: `import.meta.env` e `process.env` no.
// - Se il comando non si riesce a scomporre (virgolette o $( non chiusi, heredoc senza terminatore, comando
//   troppo lungo), si blocca.
//
// È una protezione a buona fede, non un confine di sicurezza: un comando costruito apposta per nascondere il nome
// (variabili da fuori, script che leggono il file al loro interno, `grep -r` su tutta la cartella) può sfuggire.
// L'hook (protect-secrets.mjs) esce con 2 (azione bloccata) e spiega il motivo all'agente. Test: protect-secrets.test.mjs.
import { basename } from 'node:path';

const MAX_COMMAND_LENGTH = 100_000;
const MAX_NESTING = 20;

// ---------------------------------------------------------------------------------------------------------------
// Nomi dei file protetti
// ---------------------------------------------------------------------------------------------------------------

/** Nome di file protetto, scritto per intero. */
export const isProtectedFileName = (fileName) =>
  (/^\.env(\..+)?$/.test(fileName) && fileName !== '.env.example') ||
  (/^\.dev\.vars(\..+)?$/.test(fileName) && fileName !== '.dev.vars.example') ||
  /\.key$/.test(fileName);

/** Nomi di esempio con cui si prova un nome con caratteri jolly. */
const SAMPLE_PROTECTED_NAMES = ['.env', '.env.production', '.env.local', '.env.development', '.env.test', '.dev.vars', '.dev.vars.local', 'firma.key', 'server.key'];

const hasGlob = (text) => /[*?[]/.test(text);

export function globToRegExp(glob) {
  let source = '';
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index];
    if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '[') {
      const end = glob.indexOf(']', index + 2);
      if (end === -1) source += '\\[';
      else {
        let body = glob.slice(index + 1, end);
        if (body.startsWith('!')) body = `^${body.slice(1)}`;
        source += `[${body.replace(/\\/g, '\\\\')}]`;
        index = end;
      }
    } else source += char.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return /^$/;
  }
}

/** Il nome jolly riempito in modi semplici: `.env.e*` → `.env.e`, `.env.ex`. */
function fillGlob(glob, filler) {
  return glob.replace(/\[!?([^\]]*)\]/g, (match, body) => (match.startsWith('[!') ? 'x' : body[0] ?? 'x')).replace(/\*/g, filler).replace(/\?/g, 'x');
}

/**
 * Vero se il nome (con o senza caratteri jolly) può indicare un file protetto. Come nella shell, un jolly trova i
 * file nascosti (.env…, .dev.vars…) solo se il nome comincia con un punto; per *.key, come prima, il jolly deve
 * contenere `.k` (`*.k?y` sì, `*` da solo no).
 */
export function nameCouldBeProtected(name) {
  if (!hasGlob(name)) return isProtectedFileName(name);
  if ([fillGlob(name, ''), fillGlob(name, 'x')].some(isProtectedFileName) && (name.startsWith('.') || name.includes('.k'))) return true;
  const pattern = globToRegExp(name);
  return SAMPLE_PROTECTED_NAMES.some((sample) => pattern.test(sample) && (sample.startsWith('.') ? name.startsWith('.') : name.includes('.k')));
}

/** Espande le graffe semplici: `.env{,.production}` → `.env`, `.env.production`. */
export function expandBraces(text, budget = { left: 64 }) {
  const match = /\{([^{}]*,[^{}]*)\}/.exec(text);
  if (!match || budget.left <= 0) return [text];
  return match[1].split(',').flatMap((option) => {
    budget.left--;
    return expandBraces(text.slice(0, match.index) + option + text.slice(match.index + match[0].length), budget);
  });
}

/** Vero se la parola, usata come percorso, può indicare un file protetto (anche dopo `=`, `:` o `@`). */
export function wordCouldBeProtected(word) {
  if (!word) return false;
  const pieces = new Set([word, ...word.split(/[=:,]/)].map((piece) => piece.replace(/^@/, '')));
  for (const piece of pieces) {
    for (const expanded of expandBraces(piece)) {
      const name = expanded.replace(/[/\\]+$/, '').split(/[/\\]/).pop() ?? '';
      if (name && nameCouldBeProtected(name)) return true;
    }
  }
  return false;
}

/** Nel codice: un file protetto nominato come percorso. `process.env`, `import.meta.env`, `item.key;` non contano. */
const PROTECTED_IN_CODE = [
  /(?<![\w$])\.env(?=$|[^\w.]|\.(?!example\b))/,
  /(?<![\w$])\.dev(?=[*?[{]|\.(?!vars\.example\b))/,
  /\.k(?:ey|[*?[]|e[*?[])(?=['"`]|[ \t]|$)/,
];
export const codeNamesProtectedFile = (code) => PROTECTED_IN_CODE.some((pattern) => pattern.test(code));

// ---------------------------------------------------------------------------------------------------------------
// Scomposizione del comando
// ---------------------------------------------------------------------------------------------------------------

export class UnparsableCommandError extends Error {}

/** Contenuto di `$(…)` a partire da `start` (subito dopo `$(`): rispetta virgolette e parentesi annidate. */
function readUntilClosingParen(source, start) {
  let depth = 1;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') index++;
    else if (char === "'") {
      const end = source.indexOf("'", index + 1);
      if (end === -1) throw new UnparsableCommandError('virgolette non chiuse');
      index = end;
    } else if (char === '"') index = readDoubleQuoted(source, index + 1, []).end;
    else if (char === '(') depth++;
    else if (char === ')' && --depth === 0) return { content: source.slice(start, index), end: index };
  }
  throw new UnparsableCommandError('$( non chiuso');
}

function readBacktick(source, start) {
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\\') index++;
    else if (source[index] === '`') return { content: source.slice(start, index), end: index };
  }
  throw new UnparsableCommandError('backtick non chiuso');
}

/** Testo tra virgolette doppie a partire da `start`; i `$(…)` e i backtick trovati vanno in `substitutions`. */
function readDoubleQuoted(source, start, substitutions) {
  let text = '';
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === '"') return { text, end: index };
    if (char === '\\' && index + 1 < source.length) {
      const next = source[index + 1];
      text += '$`"\\\n'.includes(next) ? next : char + next;
      index++;
    } else if (char === '$' && source[index + 1] === '(') {
      const { content, end } = readUntilClosingParen(source, index + 2);
      substitutions.push(content);
      text += '$(…)';
      index = end;
    } else if (char === '`') {
      const { content, end } = readBacktick(source, index + 1);
      substitutions.push(content);
      text += '`…`';
      index = end;
    } else text += char;
  }
  throw new UnparsableCommandError('virgolette non chiuse');
}

/** `$(…)` e backtick nel corpo di un heredoc senza virgolette nel terminatore. */
function findSubstitutions(text) {
  const substitutions = [];
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\\') index++;
    else if (text[index] === '$' && text[index + 1] === '(') {
      const { content, end } = readUntilClosingParen(text, index + 2);
      substitutions.push(content);
      index = end;
    } else if (text[index] === '`') {
      const { content, end } = readBacktick(text, index + 1);
      substitutions.push(content);
      index = end;
    }
  }
  return substitutions;
}

const newCommand = () => ({ words: [], redirects: [], heredocs: [], hereStrings: [] });

/**
 * Scompone uno script di shell in comandi semplici: parole (senza virgolette), redirezioni, heredoc, here-string.
 * Restituisce anche i `$(…)` e i backtick trovati, da analizzare come comandi a loro volta.
 */
export function parseShell(source) {
  if (source.length > MAX_COMMAND_LENGTH) throw new UnparsableCommandError('comando troppo lungo');
  const commands = [];
  const substitutions = [];
  const pendingHeredocs = [];
  let command = newCommand();
  let word = null;
  let pendingRedirect = null;

  const endWord = () => {
    if (word === null) return;
    if (pendingRedirect?.kind === 'heredoc') {
      const heredoc = { delimiter: word.text, quoted: word.quoted, stripTabs: pendingRedirect.stripTabs, body: null };
      command.heredocs.push(heredoc);
      pendingHeredocs.push(heredoc);
    } else if (pendingRedirect?.kind === 'herestring') command.hereStrings.push(word.text);
    else if (pendingRedirect) command.redirects.push(word.text);
    else command.words.push(word.text);
    pendingRedirect = null;
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (command.words.length || command.redirects.length || command.heredocs.length) commands.push(command);
    command = newCommand();
  };
  const appendToWord = (text, quoted = false) => {
    word ??= { text: '', quoted: false };
    word.text += text;
    if (quoted) word.quoted = true;
  };

  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '\n') {
      endCommand();
      // Corpo degli heredoc: le righe successive fino al terminatore.
      for (const heredoc of pendingHeredocs.splice(0)) {
        const lines = [];
        let lineStart = index + 1;
        for (;;) {
          if (lineStart > source.length) throw new UnparsableCommandError('heredoc senza terminatore');
          const lineEnd = source.indexOf('\n', lineStart);
          const line = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);
          if ((heredoc.stripTabs ? line.replace(/^\t+/, '') : line) === heredoc.delimiter) {
            index = lineEnd === -1 ? source.length : lineEnd;
            break;
          }
          lines.push(line);
          if (lineEnd === -1) throw new UnparsableCommandError('heredoc senza terminatore');
          lineStart = lineEnd + 1;
        }
        heredoc.body = lines.join('\n');
        if (!heredoc.quoted) substitutions.push(...findSubstitutions(heredoc.body));
      }
    } else if (char === ' ' || char === '\t') endWord();
    else if (char === '\\') {
      if (source[index + 1] === '\n') index++;
      else {
        appendToWord(source[index + 1] ?? '', true);
        index++;
      }
    } else if (char === "'") {
      const end = source.indexOf("'", index + 1);
      if (end === -1) throw new UnparsableCommandError('virgolette non chiuse');
      appendToWord(source.slice(index + 1, end), true);
      index = end;
    } else if (char === '$' && source[index + 1] === "'") {
      let end = index + 2;
      while (end < source.length && source[end] !== "'") end += source[end] === '\\' ? 2 : 1;
      if (end >= source.length) throw new UnparsableCommandError('virgolette non chiuse');
      appendToWord(source.slice(index + 2, end), true);
      index = end;
    } else if (char === '"') {
      const { text, end } = readDoubleQuoted(source, index + 1, substitutions);
      appendToWord(text, true);
      index = end;
    } else if (char === '$' && source[index + 1] === '(') {
      const { content, end } = readUntilClosingParen(source, index + 2);
      substitutions.push(content);
      appendToWord('$(…)');
      index = end;
    } else if (char === '`') {
      const { content, end } = readBacktick(source, index + 1);
      substitutions.push(content);
      appendToWord('`…`');
      index = end;
    } else if (char === '#' && word === null) {
      const lineEnd = source.indexOf('\n', index);
      index = (lineEnd === -1 ? source.length : lineEnd) - 1;
    } else if (';&|()'.includes(char)) {
      if (char === '&' && source[index + 1] === '>') {
        endWord();
        pendingRedirect = { kind: 'file' };
        index += source[index + 2] === '>' ? 2 : 1;
      } else {
        endCommand();
        if (source[index + 1] === char || (char === '|' && source[index + 1] === '&')) index++;
      }
    } else if (char === '<' || char === '>') {
      // Un numero subito prima (2>) indica il descrittore, non una parola.
      if (word !== null && /^\d+$/.test(word.text) && !word.quoted) word = null;
      else endWord();
      if (source.startsWith('<<<', index)) {
        pendingRedirect = { kind: 'herestring' };
        index += 2;
      } else if (source.startsWith('<<', index)) {
        const stripTabs = source[index + 2] === '-';
        pendingRedirect = { kind: 'heredoc', stripTabs };
        index += stripTabs ? 2 : 1;
      } else {
        pendingRedirect = { kind: 'file' };
        if (source[index + 1] === '>' || source[index + 1] === '|') index++;
        if (source[index + 1] === '&') {
          // 2>&1, >&2: duplicazione di un descrittore, nessun file.
          const match = /^&(\d+|-)/.exec(source.slice(index + 1));
          if (match) {
            pendingRedirect = null;
            index += match[0].length;
          }
        }
      }
    } else appendToWord(char);
  }
  endCommand();
  if (pendingHeredocs.length) throw new UnparsableCommandError('heredoc senza terminatore');
  if (pendingRedirect) throw new UnparsableCommandError('redirezione senza destinazione');
  return { commands, substitutions };
}

// ---------------------------------------------------------------------------------------------------------------
// Ruolo di ogni parola: percorso, testo, codice o comando di shell
// ---------------------------------------------------------------------------------------------------------------

const INTERPRETERS = new Set(['python', 'python2', 'python3', 'node', 'nodejs', 'deno', 'bun', 'perl', 'ruby', 'php', 'tsx', 'ts-node']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const TEXT_COMMANDS = new Set(['echo', 'printf']);
const SEARCH_COMMANDS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag']);
/** Comandi che ne avviano un altro: si guarda il comando avviato. */
const WRAPPERS = new Set(['sudo', 'env', 'time', 'nice', 'nohup', 'command', 'exec', 'builtin', 'xargs', 'timeout', 'npx', 'stdbuf']);

/** Opzioni di grep/rg con un valore: testo (pattern, numeri) o percorso (file, filtri sui nomi). */
const SEARCH_TEXT_OPTIONS = new Set(['-e', '--regexp', '-m', '--max-count', '-A', '-B', '-C', '--context', '--after-context', '--before-context', '-t', '--type', '-T', '--type-not', '-d', '-D', '-M', '-j']);
const SEARCH_PATH_OPTIONS = new Set(['-f', '--file', '--include', '--exclude', '--exclude-dir', '-g', '--glob', '--iglob', '--exclude-from']);

/**
 * Per un comando semplice restituisce i pezzi da controllare: { kind: 'path' | 'text' | 'code' | 'shell', value }.
 */
export function classifyCommand({ words, redirects, heredocs, hereStrings }) {
  const items = redirects.map((value) => ({ kind: 'path', value }));
  let index = 0;
  // Assegnazioni iniziali (F=.env): il valore è un percorso possibile.
  const skipAssignments = () => {
    while (index < words.length && /^[A-Za-z_]\w*=/.test(words[index])) {
      items.push({ kind: 'path', value: words[index].slice(words[index].indexOf('=') + 1) });
      index++;
    }
  };
  skipAssignments();
  while (index < words.length && WRAPPERS.has(basename(words[index]))) {
    const wrapper = basename(words[index]);
    index++;
    while (index < words.length && words[index].startsWith('-')) {
      items.push({ kind: 'path', value: words[index] });
      index++;
    }
    if (wrapper === 'timeout' && /^\d/.test(words[index] ?? '')) index++;
    skipAssignments();
  }
  const name = basename(words[index] ?? '');
  const args = words.slice(index + 1);
  const bodiesKind = INTERPRETERS.has(name) ? 'code' : SHELLS.has(name) ? 'shell' : 'text';
  for (const heredoc of heredocs) items.push({ kind: bodiesKind, value: heredoc.body ?? '' });
  for (const hereString of hereStrings) items.push({ kind: bodiesKind, value: hereString });
  if (!name) return items;

  const pushArgs = (classify) => {
    for (let argIndex = 0; argIndex < args.length; argIndex++) {
      const kind = classify(args[argIndex], argIndex);
      if (kind === 'next-text' || kind === 'next-code' || kind === 'next-shell' || kind === 'next-path') {
        items.push({ kind: 'path', value: args[argIndex] });
        if (argIndex + 1 < args.length) items.push({ kind: kind.slice(5), value: args[++argIndex] });
      } else items.push({ kind, value: args[argIndex] });
    }
  };

  if (TEXT_COMMANDS.has(name)) pushArgs(() => 'text');
  else if (name === 'eval') items.push({ kind: 'shell', value: args.join(' ') });
  else if (SHELLS.has(name)) pushArgs((arg) => (/^-[a-z]*c[a-z]*$/.test(arg) ? 'next-shell' : 'path'));
  else if (INTERPRETERS.has(name)) {
    pushArgs((arg, argIndex) => {
      if (name.startsWith('python') && /^-[A-Za-z]*c$/.test(arg)) return 'next-code';
      if (['-e', '--eval', '-p', '--print', '-E', '-r'].includes(arg)) return 'next-code';
      if (name === 'deno' && argIndex === 0 && arg === 'eval') return 'next-code';
      return 'path';
    });
  } else if (name === 'git') classifyGit(args, items);
  else if (name === 'gh') {
    pushArgs((arg) => {
      if (['-f', '--raw-field', '-b', '--body', '-t', '--title', '-m', '--message', '-q', '--jq', '-H', '--header'].includes(arg)) return 'next-text';
      if (arg === '-F' || arg === '--field') return 'next-path';
      if (/^--(raw-field|body|title|jq|message)=/.test(arg)) return 'text';
      return 'path';
    });
  } else if (SEARCH_COMMANDS.has(name)) classifySearch(args, items);
  else if (name === 'sed' || name === 'awk') {
    const hasScriptOption = args.some((arg) => arg === '-e' || arg === '-f' || arg === '--expression' || arg === '--file');
    let scriptSeen = hasScriptOption;
    pushArgs((arg) => {
      if (arg === '-e' || arg === '--expression' || arg === '-v') return 'next-text';
      if (arg === '-f' || arg === '--file') return 'next-path';
      if (arg.startsWith('-')) return 'path';
      if (!scriptSeen) {
        scriptSeen = true;
        return 'text';
      }
      return 'path';
    });
  } else pushArgs(() => 'path');
  return items;
}

function classifyGit(args, items) {
  let index = 0;
  // Opzioni globali: -C cartella, -c chiave=valore.
  while (index < args.length && args[index].startsWith('-')) {
    if (args[index] === '-C') items.push({ kind: 'path', value: args[++index] ?? '' });
    else if (args[index] === '-c') items.push({ kind: 'text', value: args[++index] ?? '' });
    else items.push({ kind: 'path', value: args[index] });
    index++;
  }
  const subcommand = args[index] ?? '';
  const rest = args.slice(index + 1);
  if (subcommand === 'grep') return classifySearch(rest, items);
  const takesMessage = ['commit', 'tag', 'notes', 'stash', 'merge', 'revert'].includes(subcommand);
  for (let argIndex = 0; argIndex < rest.length; argIndex++) {
    const arg = rest[argIndex];
    if (takesMessage && (arg === '--message' || /^-[a-zA-Z]*m$/.test(arg))) {
      items.push({ kind: 'text', value: rest[++argIndex] ?? '' });
    } else if (takesMessage && (arg.startsWith('--message=') || /^-m./.test(arg))) items.push({ kind: 'text', value: arg });
    else items.push({ kind: 'path', value: arg });
  }
}

function classifySearch(args, items) {
  const hasPatternOption = args.some((arg) => ['-e', '--regexp', '-f', '--file'].includes(arg) || /^--(regexp|file)=/.test(arg));
  let patternSeen = hasPatternOption;
  let optionsEnded = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!optionsEnded && arg === '--') {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && arg.startsWith('-') && arg.length > 1) {
      const [option, inlineValue] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
      const valueKind = SEARCH_TEXT_OPTIONS.has(option) ? 'text' : SEARCH_PATH_OPTIONS.has(option) ? 'path' : undefined;
      if (valueKind && inlineValue !== undefined) items.push({ kind: valueKind, value: inlineValue });
      else if (valueKind) items.push({ kind: valueKind, value: args[++index] ?? '' });
      else items.push({ kind: 'path', value: arg });
      continue;
    }
    if (!patternSeen) {
      patternSeen = true;
      items.push({ kind: 'text', value: arg });
    } else items.push({ kind: 'path', value: arg });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Controllo
// ---------------------------------------------------------------------------------------------------------------

/** Motivo del blocco per un comando di shell, oppure null se il comando non tocca file protetti. */
export function checkShellCommand(source, depth = 0) {
  if (depth > MAX_NESTING) throw new UnparsableCommandError('troppi livelli annidati');
  const { commands, substitutions } = parseShell(source);
  for (const substitution of substitutions) {
    const reason = checkShellCommand(substitution, depth + 1);
    if (reason) return reason;
  }
  for (const command of commands) {
    for (const { kind, value } of classifyCommand(command)) {
      if (kind === 'path' && wordCouldBeProtected(value)) return `il comando usa un file protetto (${value})`;
      if (kind === 'code' && codeNamesProtectedFile(value)) return 'il codice passato all\'interprete nomina un file protetto';
      if (kind === 'shell') {
        const reason = checkShellCommand(value, depth + 1);
        if (reason) return reason;
      }
    }
  }
  return null;
}

/** Motivo del blocco per una chiamata di strumento, oppure null. */
export function checkToolUse(toolName, toolInput = {}) {
  if (toolName === 'Bash') {
    try {
      return checkShellCommand(String(toolInput.command ?? ''));
    } catch (error) {
      if (error instanceof UnparsableCommandError) {
        return `comando non analizzabile (${error.message}): per sicurezza è bloccato, riscrivilo in forma più semplice`;
      }
      throw error;
    }
  }
  // Read, Edit, Write, MultiEdit, NotebookEdit, Grep, Glob: percorso, file o filtro indicati (il contenuto no).
  const paths = [toolInput.file_path, toolInput.path, toolInput.notebook_path].filter((value) => typeof value === 'string');
  if (paths.some((path) => isProtectedFileName(basename(path)))) return 'il percorso indica un file protetto';
  // Filtri sui nomi dei file: `glob` di Grep e `pattern` di Glob (il `pattern` di Grep cerca nel testo, non si controlla).
  const fileFilter = toolName === 'Grep' ? toolInput.glob : toolName === 'Glob' ? toolInput.pattern : undefined;
  if (typeof fileFilter === 'string' && wordCouldBeProtected(fileFilter)) return 'il filtro di ricerca indica file protetti';
  return null;
}

