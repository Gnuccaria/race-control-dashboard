/**
 * Protezione degli script che scrivono nel database locale (es. i dati di esempio di seedLocal.ts):
 * prima di toccare qualcosa si controlla che il bersaglio sia davvero il D1 locale di wrangler.local.jsonc.
 * Più livelli, perché basta uno sbaglio per cancellare i dati veri:
 * 1. nessun argomento che chieda il database online (`--remote`, `--env`, `--config`/`-c` con un altro file);
 * 2. la configurazione locale esiste e il suo database ha l'ID finto LOCAL_DATABASE_ID, diverso da quello vero;
 * 3. nessun binding `remote: true` nella configurazione locale.
 * In più il comando di wrangler usa sempre `--local` (vedi localWranglerArguments): anche se tutto il resto
 * fallisse, l'ID finto non corrisponde a nessun database su Cloudflare.
 */

/** ID del database in wrangler.local.jsonc: non esiste su Cloudflare. */
export const LOCAL_DATABASE_ID = '00000000-0000-0000-0000-000000000000';
export const LOCAL_CONFIG_FILE = 'wrangler.local.jsonc';
export const DATABASE_NAME = 'race-control';

/** Argomenti che porterebbero wrangler fuori dal database locale. */
const FORBIDDEN_ARGUMENTS = ['--remote', '--env', '-e', '--config', '-c', '--persist-to', '--preview'];

interface WranglerConfig {
  readonly d1_databases?: readonly { readonly database_id?: string; readonly database_name?: string; readonly remote?: boolean }[];
  readonly r2_buckets?: readonly { readonly remote?: boolean }[];
  readonly ai?: unknown;
}

/** JSON con commenti → oggetto. I commenti stanno su righe a sé, come nei file wrangler*.jsonc del progetto. */
export function parseJsonc<T>(text: string): T {
  return JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as T;
}

const databaseIdOf = (config: WranglerConfig): string | undefined =>
  config.d1_databases?.find((database) => database.database_name === DATABASE_NAME)?.database_id;

export interface LocalDatabaseCheck {
  /** Argomenti della riga di comando dello script (process.argv.slice(2)). */
  readonly commandLineArguments: readonly string[];
  /** Testo di wrangler.local.jsonc, oppure null se il file non esiste. */
  readonly localConfigText: string | null;
  /** Testo di wrangler.jsonc (produzione), per controllare che l'ID del database sia diverso. */
  readonly productionConfigText: string;
}

/** Motivi per cui lo script non deve partire; elenco vuoto = si può scrivere nel database locale. */
export function findLocalDatabaseProblems({ commandLineArguments, localConfigText, productionConfigText }: LocalDatabaseCheck): string[] {
  const problems: string[] = [];
  const forbidden = commandLineArguments.filter((argument) => FORBIDDEN_ARGUMENTS.some((name) => argument === name || argument.startsWith(`${name}=`)));
  if (forbidden.length > 0) problems.push(`argomenti non ammessi (lo script scrive solo nel database locale): ${forbidden.join(' ')}`);

  if (localConfigText === null) {
    problems.push(`manca ${LOCAL_CONFIG_FILE} nella cartella server`);
    return problems;
  }
  let localConfig: WranglerConfig;
  try {
    localConfig = parseJsonc<WranglerConfig>(localConfigText);
  } catch {
    problems.push(`${LOCAL_CONFIG_FILE} non è leggibile`);
    return problems;
  }

  const localDatabaseId = databaseIdOf(localConfig);
  if (localDatabaseId !== LOCAL_DATABASE_ID) problems.push(`il database "${DATABASE_NAME}" di ${LOCAL_CONFIG_FILE} non ha l'ID locale ${LOCAL_DATABASE_ID}`);
  const productionDatabaseId = databaseIdOf(parseJsonc<WranglerConfig>(productionConfigText));
  if (localDatabaseId !== undefined && localDatabaseId === productionDatabaseId) problems.push(`${LOCAL_CONFIG_FILE} usa l'ID del database online`);
  const hasRemoteBinding = [...(localConfig.d1_databases ?? []), ...(localConfig.r2_buckets ?? [])].some((binding) => binding.remote === true);
  if (hasRemoteBinding) problems.push(`${LOCAL_CONFIG_FILE} contiene un binding "remote": true`);
  return problems;
}

/** Argomenti di `wrangler d1 execute` per il database locale: `--local` e la configurazione locale, sempre. */
export const localWranglerArguments = (sqlFilePath: string): string[] => [
  'wrangler',
  'd1',
  'execute',
  DATABASE_NAME,
  '--local',
  '--config',
  LOCAL_CONFIG_FILE,
  '--yes',
  '--file',
  sqlFilePath,
];
