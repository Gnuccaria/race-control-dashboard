// Hook PreToolUse di Claude Code: blocca lettura e modifica dei file segreti del progetto, anche da terminale.
// Le regole di permesso (.claude/settings.json) fermano lo strumento di lettura e i comandi con il nome scritto per
// intero, ma non i nomi con caratteri jolly (es. `cat .env.prod*`): questo hook copre anche quelli.
// File protetti: .env e .env.* (tranne .env.example), .dev.vars e .dev.vars.* (tranne .dev.vars.example), *.key.
// È una protezione a buona fede, non un confine di sicurezza: un comando costruito apposta per nascondere il nome
// può sfuggire. Esce con 2 (azione bloccata) e spiega il motivo all'agente.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/** Nome di file protetto (per gli strumenti che ricevono un percorso). */
const isProtectedFileName = (fileName) =>
  (/^\.env(\..+)?$/.test(fileName) && fileName !== '.env.example') ||
  (/^\.dev\.vars(\..+)?$/.test(fileName) && fileName !== '.dev.vars.example') ||
  /\.key$/.test(fileName);

/**
 * Testo di un comando che nomina un file protetto, anche con caratteri jolly:
 * - `.env` da solo o seguito da `.qualcosa`/jolly, tranne `.env.example` (non `.envrc`);
 * - `.dev` seguito da jolly o da `.`, tranne `.dev.vars.example`;
 * - `.key`, `.k*`, `.ke*` e simili.
 */
const PROTECTED_IN_COMMAND = [
  /\.env(?=$|[^\w.]|\.(?!example\b)|[*?[])/,
  /\.dev(?=[*?[]|\.(?!vars\.example\b))/,
  /\.k(?:ey\b|[*?[]|e[*?[])/,
];

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

function block(reason) {
  process.stderr.write(`Bloccato dalla protezione dei file segreti: ${reason}. Questi file non si leggono né si modificano; se serve un valore, chiedi a Niko di inserirlo lui.\n`);
  process.exit(2);
}

const { tool_name: toolName, tool_input: toolInput = {} } = readHookInput();

if (toolName === 'Bash') {
  const command = String(toolInput.command ?? '');
  if (PROTECTED_IN_COMMAND.some((pattern) => pattern.test(command))) block('il comando nomina un file protetto (.env*, .dev.vars*, *.key)');
} else {
  // Read, Edit, Write, MultiEdit, NotebookEdit, Grep, Glob: percorso, file o filtro indicati.
  const paths = [toolInput.file_path, toolInput.path, toolInput.notebook_path].filter((value) => typeof value === 'string');
  if (paths.some((path) => isProtectedFileName(basename(path)))) block(`il percorso indica un file protetto`);
  // Filtri sui nomi dei file: `glob` di Grep e `pattern` di Glob (il `pattern` di Grep cerca nel testo, non si controlla).
  const fileFilter = toolName === 'Grep' ? toolInput.glob : toolName === 'Glob' ? toolInput.pattern : undefined;
  if (typeof fileFilter === 'string' && PROTECTED_IN_COMMAND.some((pattern) => pattern.test(fileFilter))) block('il filtro di ricerca indica file protetti');
}
process.exit(0);
