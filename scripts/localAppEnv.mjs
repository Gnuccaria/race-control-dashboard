// Ambiente dell'app per `npm run desktop:dev:local` (scripts/startLocalApp.mjs), in funzioni pure e provate
// da localAppEnv.test.mjs.
//
// Sicurezza: tutto ciò che si chiama VITE_* finisce nell'app compilata. Per questo dal file delle variabili
// del server (server/.dev.vars) si leggono SOLO le quattro chiavi degli ID, per nome: DISCORD_BOT_TOKEN e
// il resto del file non entrano mai nell'ambiente di Vite o Tauri.

/** Indirizzo del server locale (`npm run server:dev`); lo stesso di LOCAL_SERVER_URL in src/config/appServerMode.ts. */
export const LOCAL_SERVER_URL = 'http://127.0.0.1:8787';

/** Chiave del server (server/.dev.vars) → variabile dell'app. DISCORD_REQUIRED_ROLE_ID è il ruolo Direttore Gara. */
export const DISCORD_ID_KEY_MAP = Object.freeze({
  DISCORD_GUILD_ID: 'VITE_DISCORD_GUILD_ID',
  DISCORD_ORGANIZATION_ROLE_ID: 'VITE_DISCORD_ORGANIZATION_ROLE_ID',
  DISCORD_REQUIRED_ROLE_ID: 'VITE_DISCORD_RACE_CONTROL_ROLE_ID',
  DISCORD_STEWARDS_ROLE_ID: 'VITE_DISCORD_STEWARDS_ROLE_ID',
});

/** Un ID Discord è un numero (snowflake): così si scartano anche i segnaposto del file di esempio. */
const DISCORD_ID_PATTERN = /^\d{5,30}$/;

/**
 * Legge dal testo del file SOLO le chiavi indicate (formato KEY=valore, con eventuali virgolette).
 * Le altre righe non vengono nemmeno interpretate.
 */
export function pickVarsByName(fileText, keys) {
  const picked = {};
  for (const line of fileText.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!match || !keys.includes(match[1])) continue;
    picked[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return picked;
}

/** ID di prova dal testo del file; `missingKeys` elenca le chiavi assenti, vuote o con un segnaposto. */
export function readLocalDiscordIds(fileText) {
  const serverKeys = Object.keys(DISCORD_ID_KEY_MAP);
  const values = pickVarsByName(fileText, serverKeys);
  const ids = {};
  const missingKeys = [];
  for (const serverKey of serverKeys) {
    const value = values[serverKey] ?? '';
    if (DISCORD_ID_PATTERN.test(value)) ids[DISCORD_ID_KEY_MAP[serverKey]] = value;
    else missingKeys.push(serverKey);
  }
  return { ids, missingKeys };
}

/** Variabili ereditate dal terminale che non devono arrivare all'app: VITE_* (finirebbero nel pacchetto) e DISCORD_*. */
const isStrippedVariable = (name) => /^VITE_/i.test(name) || /^DISCORD_/i.test(name);

/**
 * Ambiente di Vite e Tauri per il server locale: quello del terminale senza VITE_* e DISCORD_*, più
 * l'indirizzo del server locale, la modalità e i quattro ID di prova. Nient'altro.
 */
export function buildLocalAppEnv(baseEnv, ids) {
  const env = {};
  for (const [name, value] of Object.entries(baseEnv)) {
    if (!isStrippedVariable(name)) env[name] = value;
  }
  return { ...env, VITE_CREW_API_URL: LOCAL_SERVER_URL, VITE_APP_SERVER: 'local', ...ids };
}

/** Ambiente per il server online: senza VITE_* e DISCORD_* del terminale, così valgono gli ID Discord veri. */
export function buildOnlineAppEnv(baseEnv, onlineServerUrl) {
  const env = {};
  for (const [name, value] of Object.entries(baseEnv)) {
    if (!isStrippedVariable(name)) env[name] = value;
  }
  return { ...env, VITE_CREW_API_URL: onlineServerUrl, VITE_APP_SERVER: 'online' };
}

export const missingIdsMessage = (missingKeys) =>
  '\n✖ Avvio con il server locale fermato: mancano gli ID del server Discord di prova.\n' +
  `  In server/.dev.vars aggiungi (o correggi) ${missingKeys.join(', ')}\n` +
  '  con gli ID del server di prova (vedi server/.dev.vars.example).\n' +
  '  Non si ripiega sugli ID del server vero. Per lavorare sui dati veri: npm run desktop:dev:online\n';
