// Hook PreToolUse di Claude Code (strumento Bash): blocca ogni `git push` che finirebbe su `main`.
// Secondo livello dopo la protezione di main su GitHub (ruleset «Protezione main») e le regole di .claude/settings.json,
// che leggono solo il testo del comando: qui si calcola il branch di destinazione vero.
// - Con un branch indicato (`git push origin x`, `x:main`, `+x`, `HEAD`, `refs/heads/main`, `--delete main`): la
//   destinazione è quella scritta; HEAD (o @) vale il branch corrente.
// - Senza branch (`git push`, `git push origin`): il branch corrente e il suo upstream (push.default «simple»);
//   blocca se uno dei due è main.
// - `--all` e `--mirror` pushano anche main: bloccati.
// Segue `cd <cartella>` e `git -C <cartella>` per sapere in quale repository gira il comando.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PROTECTED_BRANCH = 'main';

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

function block(reason) {
  process.stderr.write(`Bloccato: ${reason}. Su main non si pusha mai: si lavora sul proprio branch claude/* e main si aggiorna solo con una Pull Request, che unisce Niko.\n`);
  process.exit(2);
}

/** Parole di un comando, con le virgolette semplici e doppie (basta per i comandi git). */
function words(segment) {
  return [...segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');
}

/** Esegue git nella cartella indicata; null se fallisce (es. nessun upstream). */
function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** refs/heads/main → main; refs/remotes/origin/main → main; origin/main → main (solo per l'upstream). */
const branchName = (ref) => ref.replace(/^refs\/heads\//, '');

/** Opzioni di git push che prendono un valore nella parola successiva. */
const PUSH_OPTIONS_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
/** Opzioni globali di git (prima del comando) che prendono un valore. */
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

/** Destinazioni (branch remoti) di un `git push`, o un motivo per bloccarlo. */
function checkPush(pushArgs, cwd) {
  const positional = [];
  for (let index = 0; index < pushArgs.length; index += 1) {
    const word = pushArgs[index] ?? '';
    if (word === '--all' || word === '--mirror' || word === '--branches') block(`\`git push ${word}\` pusherebbe anche ${PROTECTED_BRANCH}`);
    if (PUSH_OPTIONS_WITH_VALUE.has(word)) index += 1;
    else if (!word.startsWith('-')) positional.push(word);
  }
  const [, ...refspecs] = positional;
  const currentBranch = git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);

  if (refspecs.length === 0) {
    // Senza branch: si pusha il branch corrente sul suo upstream.
    const upstream = git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    const upstreamBranch = upstream?.includes('/') ? upstream.slice(upstream.indexOf('/') + 1) : null;
    if (currentBranch === PROTECTED_BRANCH) block(`\`git push\` senza branch dal branch ${PROTECTED_BRANCH}`);
    if (upstreamBranch === PROTECTED_BRANCH) block(`il branch corrente (${currentBranch ?? '?'}) ha come upstream ${upstream}`);
    return;
  }

  for (const rawRefspec of refspecs) {
    const refspec = rawRefspec.replace(/^\+/, '');
    const [source = '', destination] = refspec.includes(':') ? refspec.split(':') : [refspec, undefined];
    const isHead = source === 'HEAD' || source === '@';
    const target = destination !== undefined && destination !== '' ? destination : isHead ? (currentBranch ?? '') : source;
    if (branchName(target) === PROTECTED_BRANCH) block(`\`git push … ${rawRefspec}\` finirebbe su ${PROTECTED_BRANCH}`);
  }
}

const { tool_name: toolName, tool_input: toolInput = {}, cwd: startCwd = process.cwd() } = readHookInput();
if (toolName !== 'Bash') process.exit(0);

let cwd = startCwd;
for (const segment of String(toolInput.command ?? '').split(/&&|\|\||;|\||\n/)) {
  const tokens = words(segment.trim());
  if (tokens[0] === 'cd' && tokens[1]) {
    cwd = resolve(cwd, tokens[1]);
    continue;
  }
  if (tokens[0] !== 'git') continue;
  let index = 1;
  let gitCwd = cwd;
  while (index < tokens.length && (tokens[index] ?? '').startsWith('-')) {
    const option = tokens[index] ?? '';
    if (option === '-C') gitCwd = resolve(gitCwd, tokens[index + 1] ?? '.');
    index += GIT_OPTIONS_WITH_VALUE.has(option) ? 2 : 1;
  }
  if (tokens[index] === 'push') checkPush(tokens.slice(index + 1), gitCwd);
}
process.exit(0);
