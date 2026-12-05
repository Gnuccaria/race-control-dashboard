// Hook PreToolUse di Claude Code: blocca le modifiche alle migrazioni già esistenti in server/migrations/.
// Le regole (cosa conta come modifica, come si scompone un comando) sono in protect-migrations-rules.mjs.
// Migrazioni esistenti = file .sql presenti su origin/main; se git non risponde (nessun repository, origin/main
// mancante) contano tutti i file .sql della cartella, per sicurezza.
// Esce con 2 (azione bloccata) e spiega il motivo all'agente; anche un errore interno blocca.
import { readFileSync } from 'node:fs';

import { checkToolUse, existingMigrationNames } from './protect-migrations-rules.mjs';

const RELEVANT_TOOLS = new Set(['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

const input = readHookInput();
const { tool_name: toolName, tool_input: toolInput } = input;
if (!RELEVANT_TOOLS.has(toolName)) process.exit(0);

const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
const projectDir = process.env.CLAUDE_PROJECT_DIR || cwd;
let reason;
try {
  reason = checkToolUse(toolName, toolInput ?? {}, { cwd, projectDir, protectedNames: existingMigrationNames(projectDir) });
} catch {
  reason = 'errore interno del controllo: per sicurezza il comando è bloccato';
}
if (reason) {
  process.stderr.write(
    `Bloccato dalla protezione delle migrazioni: ${reason}. Le migrazioni già su main non si modificano (possono essere già applicate al database online): per cambiare lo schema crea una migrazione nuova server/migrations/00NN_descrizione.sql con il numero successivo.\n`,
  );
  process.exit(2);
}
process.exit(0);
