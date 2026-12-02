// Hook PreToolUse di Claude Code: blocca lettura e modifica dei file segreti del progetto, anche da terminale.
// Le regole (cosa è un file protetto, come si scompone un comando) sono in protect-secrets-rules.mjs.
// Esce con 2 (azione bloccata) e spiega il motivo all'agente; anche un errore interno blocca.
import { readFileSync } from 'node:fs';

import { checkToolUse } from './protect-secrets-rules.mjs';

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

const { tool_name: toolName, tool_input: toolInput } = readHookInput();
let reason;
try {
  reason = checkToolUse(toolName, toolInput ?? {});
} catch {
  reason = 'errore interno del controllo: per sicurezza il comando è bloccato';
}
if (reason) {
  process.stderr.write(`Bloccato dalla protezione dei file segreti: ${reason}. Questi file non si leggono né si modificano; se serve un valore, chiedi a Niko di inserirlo lui.\n`);
  process.exit(2);
}
process.exit(0);
