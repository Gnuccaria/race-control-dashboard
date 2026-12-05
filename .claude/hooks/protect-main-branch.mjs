// Hook PreToolUse di Claude Code (strumento Bash): blocca ogni `git push` che finirebbe su `main` e ogni comando
// che crea, sposta, cancella o pusha un tag o una release (i tag di rilascio li crea solo Niko dal suo PC:
// decisione 8 di docs/specs/firma-rilascio.md).
// Secondo livello dopo la protezione di main e il Tag ruleset su GitHub e le regole di .claude/settings.json,
// che leggono solo il testo del comando: qui si calcola la destinazione vera.
// Push su main:
// - Con un branch indicato (`git push origin x`, `x:main`, `+x`, `HEAD`, `refs/heads/main`, `--delete main`): la
//   destinazione è quella scritta; HEAD (o @) vale il branch corrente.
// - Senza branch (`git push`, `git push origin`): il branch corrente e il suo upstream (push.default «simple»);
//   blocca se uno dei due è main.
// - `--all`, `--branches` e `--mirror` (anche abbreviate, come le accetta git) pushano anche main: bloccati.
// Tag:
// - `git tag` bloccato, tranne l'elenco (`git tag`, `git tag -l …`, `--contains`, `--points-at` …);
// - `git update-ref` su `refs/tags/…`;
// - `git push` con `--tags`, `--follow-tags` (anche abbreviate o da `push.followTags`), `tag <nome>`, `refs/tags/…`
//   o un nome che nel repository esiste come tag e non come branch (anche senza la v, anche con `--delete`).
// Release e tag su GitHub senza git:
// - `gh release create|delete|delete-asset|edit|upload`;
// - `gh api` con un metodo diverso da GET (esplicito, o POST implicito per i campi e `--input`) verso
//   `repos/…` o `repositories/<id>/` seguito da `git/refs`, `git/tags` o `releases`;
// - `gh api graphql` con una mutazione sui ref, o con la richiesta in un file (non si può leggere qui).
//   Le letture e le altre chiamate (per esempio l'apertura delle PR) restano libere.
// Come legge il comando:
// - lo divide su `&&`, `||`, `;`, `|`, `&`, parentesi e a capo fuori dalle virgolette: il testo tra virgolette
//   (per esempio la descrizione di una PR) non viene preso per un comando;
// - controlla anche i comandi dentro `$(…)`, i backtick, `bash|sh|zsh -c '…'` ed `eval`, e salta `env`,
//   `command`, `nohup`, `nice`, `time`, `timeout` e il percorso del programma (`/usr/bin/git`);
// - salta i commenti (`# …`) e i redirect (`> file`, `2>&1`); le righe di un heredoc le legge come comandi;
// - segue `cd <cartella>` e `git -C <cartella>` per sapere in quale repository gira il comando.
// Limiti noti: non legge `remote.<nome>.push` né le configurazioni scritte nello stesso comando prima del push.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const PROTECTED_BRANCH = 'main';
const MAX_NESTING = 5;

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

function blockMain(reason) {
  process.stderr.write(`Bloccato: ${reason}. Su main non si pusha mai: si lavora sul proprio branch claude/* e main si aggiorna solo con una Pull Request, che unisce Niko.\n`);
  process.exit(2);
}

function blockTag(reason) {
  process.stderr.write(
    `Bloccato: ${reason}. I tag e le release li crea Niko dal suo PC (decisione 8 di docs/specs/firma-rilascio.md): l'agente prepara versione, PR e controlli, poi si ferma e indica a Niko i comandi da lanciare (\`git tag vX.Y.Z\` da main aggiornato e \`git push origin vX.Y.Z\`).\n`,
  );
  process.exit(2);
}

/** Fine di `$(…)` che inizia in `start` (subito dopo `$(`): indice della parentesi che la chiude. */
function closingParen(command, start) {
  let depth = 1;
  for (let index = start; index < command.length; index += 1) {
    if (command[index] === '(') depth += 1;
    else if (command[index] === ')' && --depth === 0) return index;
  }
  return command.length;
}

/**
 * Divide il comando in comandi semplici, ognuno come elenco di parole, come farebbe la shell per quanto serve qui.
 * I testi di `$(…)` e dei backtick (anche tra virgolette doppie) tornano a parte, da controllare come comandi.
 */
function parseShell(command) {
  const commands = [];
  const nested = [];
  let current = [];
  let word = '';
  let inWord = false;
  let quote = null;
  let skipNextWord = false;
  const endWord = () => {
    if (inWord) {
      if (skipNextWord) skipNextWord = false;
      else current.push(word);
    }
    word = '';
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (current.length > 0) commands.push(current);
    current = [];
  };
  /** `$(…)` o backtick che iniziano in `index`: il testo va in `nested`; restituisce l'indice dell'ultimo carattere. */
  const substitution = (index) => {
    if (command[index] === '`') {
      const end = command.indexOf('`', index + 1);
      const stop = end === -1 ? command.length : end;
      nested.push(command.slice(index + 1, stop));
      return stop;
    }
    const end = closingParen(command, index + 2);
    nested.push(command.slice(index + 2, end));
    return end;
  };
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    const startsSubstitution = char === '`' || (char === '$' && command[index + 1] === '(');
    if (quote === "'") {
      if (char === quote) quote = null;
      else word += char;
    } else if (quote === '"') {
      if (char === quote) quote = null;
      else if (startsSubstitution) index = substitution(index);
      else if (char === '\\' && index + 1 < command.length) word += command[++index];
      else word += char;
    } else if (startsSubstitution) {
      index = substitution(index);
      inWord = true;
    } else if (char === "'" || char === '"') {
      quote = char;
      inWord = true;
    } else if (char === '\\') {
      const next = command[index + 1];
      index += 1;
      if (next !== undefined && next !== '\n') {
        word += next;
        inWord = true;
      }
    } else if (char === '#' && !inWord) {
      // Commento fino a fine riga.
      while (index + 1 < command.length && command[index + 1] !== '\n') index += 1;
    } else if (char === '>' || char === '<') {
      // Redirect: il numero davanti (2>) e il file dopo non sono argomenti; `>&1` e `2>&-` non hanno file.
      if (inWord && /^\d+$/.test(word)) {
        word = '';
        inWord = false;
      } else endWord();
      let next = index + 1;
      while (command[next] === '>' || command[next] === '<') next += 1;
      if (command[next] === '&') {
        next += 1;
        while (/[\d-]/.test(command[next] ?? '')) next += 1;
      } else {
        if (command[next] === '|') next += 1;
        skipNextWord = true;
      }
      index = next - 1;
    } else if (char === ' ' || char === '\t') {
      endWord();
    } else if ('\n;&|()'.includes(char)) {
      endCommand();
    } else {
      word += char;
      inWord = true;
    }
  }
  endCommand();
  return { commands, nested };
}

/** Esegue git nella cartella indicata; null se fallisce (es. nessun upstream). */
function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const refExists = (cwd, ref) => git(cwd, ['show-ref', '--verify', '--quiet', ref]) !== null;
/** Un nome scritto senza prefisso che nel repository è un tag e non un branch. */
const isLocalTagName = (cwd, name) => name !== '' && !name.startsWith('refs/') && refExists(cwd, `refs/tags/${name}`) && !refExists(cwd, `refs/heads/${name}`);
const isTrue = (value) => /^(true|yes|on|1|)$/i.test(value);
/** Opzione lunga scritta per intero o abbreviata, come la accetta git (almeno `--` più un carattere). */
const isLongOption = (word, option) => word.length >= 3 && option.startsWith(word);

/** refs/heads/main → main. */
const branchName = (ref) => ref.replace(/^refs\/heads\//, '');

/** Opzioni di git push che prendono un valore nella parola successiva. */
const PUSH_OPTIONS_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
/** Opzioni globali di git (prima del comando) che prendono un valore. */
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

/** Controlla un `git push`: blocca se finirebbe su main o se pusha un tag. */
function checkPush(pushArgs, cwd, gitConfigs) {
  const positional = [];
  let deleting = false;
  for (let index = 0; index < pushArgs.length; index += 1) {
    const word = pushArgs[index] ?? '';
    if (word.startsWith('--')) {
      const pushesMain = ['--all', '--mirror', '--branches'].find((option) => isLongOption(word, option));
      if (pushesMain) blockMain(`\`git push ${word}\` (${pushesMain}) pusherebbe anche ${PROTECTED_BRANCH}`);
      if (isLongOption(word, '--tags') || isLongOption(word, '--follow-tags')) blockTag(`\`git push ${word}\` pusherebbe i tag`);
      if (word.length >= 4 && '--delete'.startsWith(word)) deleting = true;
    }
    if (word === '-d') deleting = true;
    if (PUSH_OPTIONS_WITH_VALUE.has(word)) index += 1;
    else if (!word.startsWith('-')) positional.push(word);
  }
  // push.followTags: dalle opzioni -c (basta un valore vero) o dalla configurazione del repository.
  const followTagsValues = gitConfigs.filter((config) => /^push\.followtags(=|$)/i.test(config)).map((config) => config.split('=')[1] ?? '');
  if (followTagsValues.length === 0) {
    const configured = git(cwd, ['config', '--get', 'push.followTags']);
    if (configured !== null) followTagsValues.push(configured);
  }
  if (followTagsValues.some(isTrue)) blockTag('con `push.followTags` attivo `git push` pusherebbe anche i tag');

  const [, ...refspecs] = positional;
  const currentBranch = git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);

  if (refspecs.length === 0) {
    // Senza branch: si pusha il branch corrente sul suo upstream.
    const upstream = git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    const upstreamBranch = upstream?.includes('/') ? upstream.slice(upstream.indexOf('/') + 1) : null;
    if (currentBranch === PROTECTED_BRANCH) blockMain(`\`git push\` senza branch dal branch ${PROTECTED_BRANCH}`);
    if (upstreamBranch === PROTECTED_BRANCH) blockMain(`il branch corrente (${currentBranch ?? '?'}) ha come upstream ${upstream}`);
    return;
  }

  if (refspecs.includes('tag')) blockTag('`git push … tag <nome>` pusherebbe un tag');
  for (const rawRefspec of refspecs) {
    const refspec = rawRefspec.replace(/^\+/, '');
    const [source = '', destination] = refspec.includes(':') ? refspec.split(':') : [refspec, undefined];
    const isHead = source === 'HEAD' || source === '@';
    const target = destination !== undefined && destination !== '' ? destination : isHead ? (currentBranch ?? '') : source;
    if (branchName(target) === PROTECTED_BRANCH) blockMain(`\`git push … ${rawRefspec}\` finirebbe su ${PROTECTED_BRANCH}`);
    if (source.startsWith('refs/tags/') || target.startsWith('refs/tags/')) blockTag(`\`git push … ${rawRefspec}\` toccherebbe un tag`);
    if ((!isHead && isLocalTagName(cwd, source)) || isLocalTagName(cwd, target)) {
      blockTag(`\`git push … ${rawRefspec}\` ${deleting ? 'cancellerebbe' : 'pusherebbe'} un tag`);
    }
  }
}

/** Opzioni di `git tag` che lo mettono in modalità elenco (--sort, --format e --column da sole no). */
const TAG_LIST_OPTION = /^(-l|--list|-n\d*|--contains|--no-contains|--points-at|--merged|--no-merged)(=.*)?$/;
/** Opzioni di `git tag` che creano, firmano, spostano o cancellano. */
const TAG_WRITE_OPTION = /^(-[adsufmFe]+|--delete|--annotate|--sign|--no-sign|--local-user(=.*)?|--force|--message(=.*)?|--file(=.*)?|--edit|--create-reflog)$/;

/** Controlla un `git tag`: consentito solo l'elenco. */
function checkTag(tagArgs) {
  if (tagArgs.length === 0) return;
  const listing = tagArgs.some((word) => TAG_LIST_OPTION.test(word));
  const writing = tagArgs.some((word) => TAG_WRITE_OPTION.test(word));
  if (listing && !writing) return;
  blockTag(`\`git tag ${tagArgs.join(' ')}\` creerebbe, sposterebbe o cancellerebbe un tag`);
}

/** Sottocomandi di `gh release` che creano o modificano. */
const RELEASE_WRITE_COMMANDS = new Set(['create', 'delete', 'delete-asset', 'edit', 'upload']);
/** Opzioni di `gh api` che prendono un valore nella parola successiva (oltre a metodo, campi e --input). */
const GH_API_OPTIONS_WITH_VALUE = new Set(['-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '-p', '--preview', '--cache']);
/** Percorsi dell'API di GitHub su cui una scrittura crea o cambia tag, ref o release. */
const PROTECTED_API_PATH = /^(repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/(git\/refs|git\/tags|releases)(\/|$)/;
const GRAPHQL_REF_MUTATION = /\b(createRef|updateRef|updateRefs|deleteRef)\b/;

/** Controlla `gh release …` e `gh api …`. */
function checkGh(ghArgs) {
  const [subcommand, ...rest] = ghArgs;
  if (subcommand === 'release') {
    const positional = [];
    for (let index = 0; index < rest.length; index += 1) {
      const word = rest[index] ?? '';
      if (word === '-R' || word === '--repo') index += 1;
      else if (!word.startsWith('-')) positional.push(word);
    }
    if (RELEASE_WRITE_COMMANDS.has(positional[0] ?? '')) blockTag(`\`gh release ${positional[0]}\` creerebbe o modificherebbe una release e il suo tag`);
    return;
  }
  if (subcommand !== 'api') return;

  let method = null;
  let hasInput = false;
  let endpoint = null;
  /** Campi della richiesta; `typed` per -F/--field, che leggono un file con `=@`. */
  const fields = [];
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] ?? '';
    if (word === '-X' || word === '--method') method = rest[++index] ?? '';
    else if (word.startsWith('--method=')) method = word.slice('--method='.length);
    else if (/^-X./.test(word)) method = word.slice(2);
    else if (word === '-f' || word === '--raw-field') fields.push({ value: rest[++index] ?? '', typed: false });
    else if (word === '-F' || word === '--field') fields.push({ value: rest[++index] ?? '', typed: true });
    else if (word.startsWith('--raw-field=') || /^-f./.test(word)) fields.push({ value: word.replace(/^(--raw-field=|-f)/, ''), typed: false });
    else if (word.startsWith('--field=') || /^-F./.test(word)) fields.push({ value: word.replace(/^(--field=|-F)/, ''), typed: true });
    else if (word === '--input') {
      hasInput = true;
      index += 1;
    } else if (word.startsWith('--input=')) hasInput = true;
    else if (GH_API_OPTIONS_WITH_VALUE.has(word)) index += 1;
    else if (!word.startsWith('-')) endpoint ??= word;
  }
  // Come gh: senza metodo esplicito, con campi o --input la richiesta è un POST.
  const effectiveMethod = (method ?? (hasInput || fields.length > 0 ? 'POST' : 'GET')).toUpperCase();
  const path = (endpoint ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '').replace(/\?.*$/, '');
  if (path === 'graphql') {
    if (fields.some((field) => GRAPHQL_REF_MUTATION.test(field.value))) blockTag('`gh api graphql` con una mutazione sui ref creerebbe o modificherebbe un tag');
    if (hasInput || fields.some((field) => field.typed && /^[^=]*=@/.test(field.value))) blockTag('`gh api graphql` con la richiesta in un file potrebbe creare o modificare un tag: qui non si può controllare');
    return;
  }
  if (PROTECTED_API_PATH.test(path) && effectiveMethod !== 'GET' && effectiveMethod !== 'HEAD') {
    blockTag(`\`gh api\` con ${effectiveMethod} su ${path} creerebbe o modificherebbe tag, ref o release`);
  }
}

/** Programmi che ne lanciano un altro: si saltano, con le loro opzioni (e i valori di quelle indicate). */
const WRAPPERS = new Map([
  ['env', new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string'])],
  ['command', new Set()],
  ['builtin', new Set()],
  ['exec', new Set(['-a'])],
  ['nohup', new Set()],
  ['nice', new Set(['-n', '--adjustment'])],
  ['time', new Set(['-f', '--format', '-o', '--output'])],
  ['timeout', new Set(['-s', '--signal', '-k', '--kill-after'])],
  ['sudo', new Set(['-u', '--user', '-g', '--group'])],
]);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const isAssignment = (word) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);

/** Toglie assegnazioni e wrapper davanti al programma vero. */
function unwrap(command) {
  let tokens = command;
  for (;;) {
    while (tokens.length > 0 && isAssignment(tokens[0] ?? '')) tokens = tokens.slice(1);
    const name = basename(tokens[0] ?? '');
    const optionsWithValue = WRAPPERS.get(name);
    if (!optionsWithValue) return tokens;
    let index = 1;
    while (index < tokens.length && (tokens[index] ?? '').startsWith('-')) index += optionsWithValue.has(tokens[index] ?? '') ? 2 : 1;
    if (name === 'timeout') index += 1; // la durata
    tokens = tokens.slice(index);
  }
}

let cwd = process.cwd();

/** Controlla un testo di comandi, compresi quelli annidati, fino a MAX_NESTING livelli. */
function checkCommandText(text, depth = 0) {
  if (depth > MAX_NESTING) return;
  const { commands, nested } = parseShell(text);
  for (const inner of nested) checkCommandText(inner, depth + 1);
  for (const command of commands) checkSimpleCommand(unwrap(command), depth);
}

function checkSimpleCommand(tokens, depth) {
  const name = basename(tokens[0] ?? '');
  if (name === 'cd' && tokens[1]) {
    cwd = resolve(cwd, tokens[1]);
    return;
  }
  if (SHELLS.has(name)) {
    const scriptIndex = tokens.findIndex((word, index) => index > 0 && /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
    if (scriptIndex !== -1 && tokens[scriptIndex + 1] !== undefined) checkCommandText(tokens[scriptIndex + 1], depth + 1);
    return;
  }
  if (name === 'eval') {
    checkCommandText(tokens.slice(1).join(' '), depth + 1);
    return;
  }
  if (name === 'gh') {
    checkGh(tokens.slice(1));
    return;
  }
  if (name !== 'git') return;
  let index = 1;
  let gitCwd = cwd;
  const gitConfigs = [];
  while (index < tokens.length && (tokens[index] ?? '').startsWith('-')) {
    const option = tokens[index] ?? '';
    if (option === '-C') gitCwd = resolve(gitCwd, tokens[index + 1] ?? '.');
    if (option === '-c') gitConfigs.push(tokens[index + 1] ?? '');
    index += GIT_OPTIONS_WITH_VALUE.has(option) ? 2 : 1;
  }
  const subcommand = tokens[index];
  const args = tokens.slice(index + 1);
  if (subcommand === 'push') checkPush(args, gitCwd, gitConfigs);
  if (subcommand === 'tag') checkTag(args);
  if (subcommand === 'update-ref' && args.some((word) => word.startsWith('refs/tags/'))) blockTag('`git update-ref` su refs/tags/ creerebbe, sposterebbe o cancellerebbe un tag');
}

const { tool_name: toolName, tool_input: toolInput = {}, cwd: startCwd } = readHookInput();
if (toolName !== 'Bash') process.exit(0);
if (startCwd) cwd = startCwd;
checkCommandText(String(toolInput.command ?? ''));
process.exit(0);
