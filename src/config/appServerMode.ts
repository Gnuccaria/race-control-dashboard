/**
 * Regole pure (senza import.meta) sul server a cui è collegata l'app e sugli ID Discord: le usa l'app
 * (discordConfig.ts) e le usa vite.config.ts, che così può fermarsi prima di avviare o compilare.
 *
 * Modalità (variabile VITE_APP_SERVER, impostata dagli script di avvio):
 * - `local`: `npm run desktop:dev:local` (scripts/startLocalApp.mjs), server locale e Discord di prova;
 * - `online`: `npm run desktop:dev:online` (scripts/startOnlineApp.mjs), server e dati veri;
 * - assente: installer e `npm run dev`.
 */

/** Indirizzo del server locale (`npm run server:dev`). 127.0.0.1 e non localhost: su Windows localhost può essere IPv6. */
export const LOCAL_SERVER_URL = 'http://127.0.0.1:8787';

/** ID del server Discord vero e dei suoi ruoli: predefiniti per l'installer e per `desktop:dev:online`. */
export const DEFAULT_DISCORD_IDS = {
  /** Server in cui si verifica il ruolo. */
  guildId: '1569698028938600458',
  /** Ruolo Organizzazione: Gestisci campionato (e accesso all'app). */
  organizationRoleId: '1569700040602292346',
  /** Ruolo Direttore Gara: Strumenti pre-gara e strumenti della Direzione Gara (e accesso all'app). Nel server è DISCORD_REQUIRED_ROLE_ID. */
  raceControlRoleId: '1569716852886605844',
  /** Ruolo Commissari Sportivi: strumenti dei Commissari Sportivi (e accesso all'app). */
  stewardsRoleId: '1569718968183296130',
} as const;

export type DiscordIds = { readonly [Key in keyof typeof DEFAULT_DISCORD_IDS]: string };

/** Variabile VITE_* da cui si legge ogni ID (la stessa che scripts/localAppEnv.mjs ricava da server/.dev.vars). */
export const DISCORD_ID_ENV_KEYS: Readonly<Record<keyof DiscordIds, string>> = {
  guildId: 'VITE_DISCORD_GUILD_ID',
  organizationRoleId: 'VITE_DISCORD_ORGANIZATION_ROLE_ID',
  raceControlRoleId: 'VITE_DISCORD_RACE_CONTROL_ROLE_ID',
  stewardsRoleId: 'VITE_DISCORD_STEWARDS_ROLE_ID',
};

export type EnvValues = Readonly<Record<string, string | boolean | undefined>>;

const readText = (env: EnvValues, key: string): string => {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
};

export const isLocalServerMode = (env: EnvValues): boolean => readText(env, 'VITE_APP_SERVER') === 'local';

/** Variabili degli ID mancanti in modalità locale (vuoto se non si è in modalità locale o se ci sono tutte). */
export function findMissingLocalDiscordIdKeys(env: EnvValues): string[] {
  if (!isLocalServerMode(env)) return [];
  return Object.values(DISCORD_ID_ENV_KEYS).filter((key) => !readText(env, key));
}

export const missingLocalDiscordIdsMessage = (missingKeys: readonly string[]): string =>
  `Avvio con il server locale fermato: mancano gli ID del server Discord di prova (${missingKeys.join(', ')}).\n` +
  'Aggiungili in server/.dev.vars (vedi server/.dev.vars.example): DISCORD_GUILD_ID, DISCORD_ORGANIZATION_ROLE_ID,\n' +
  'DISCORD_REQUIRED_ROLE_ID e DISCORD_STEWARDS_ROLE_ID. Non si usano gli ID del server vero.';

/**
 * ID Discord dell'app. In modalità locale devono arrivare tutti dall'ambiente (server di prova): se ne manca uno
 * si ferma, senza ripiegare sugli ID veri. Negli altri casi valgono i predefiniti, se non indicati.
 */
export function resolveDiscordIds(env: EnvValues): DiscordIds {
  const missingKeys = findMissingLocalDiscordIdKeys(env);
  if (missingKeys.length > 0) throw new Error(missingLocalDiscordIdsMessage(missingKeys));
  const resolved = { ...DEFAULT_DISCORD_IDS } as Record<keyof DiscordIds, string>;
  for (const [name, key] of Object.entries(DISCORD_ID_ENV_KEYS) as [keyof DiscordIds, string][]) {
    const value = readText(env, key);
    if (value) resolved[name] = value;
  }
  return resolved;
}

/** Vero se l'indirizzo punta a questo computer (127.0.0.1, localhost, ::1). */
export function isLocalAddress(serverUrl: string): boolean {
  const trimmedUrl = serverUrl.trim();
  // Senza protocollo ("localhost:8787") URL leggerebbe "localhost" come protocollo.
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmedUrl) ? trimmedUrl : `http://${trimmedUrl}`;
  let hostname: string;
  try {
    hostname = new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.startsWith('127.') || hostname === '[::1]';
}

/** Protezione dell'installer: la build di produzione non può puntare a un server su questo computer. */
export function assertInstallerServerUrl(serverUrl: string | undefined): void {
  if (serverUrl && isLocalAddress(serverUrl)) {
    throw new Error(
      `Build dell'installer fermata: VITE_CREW_API_URL punta a un server locale (${serverUrl}).\n` +
        "L'installer deve usare il server su Cloudflare: controlla .env.production e che nell'ambiente non sia rimasto\n" +
        'VITE_CREW_API_URL di desktop:dev:local.',
    );
  }
}

/** Forma minima di src-tauri/capabilities/default.json che serve al controllo dell'indirizzo del server. */
export interface HttpCapability {
  readonly permissions: readonly (string | { readonly identifier: string; readonly allow?: readonly { readonly url: string }[] })[];
}

const DISCORD_ORIGIN = 'https://discord.com';

/** Origine (schema, host e porta) di un indirizzo, o undefined se non è leggibile come URL. */
function originOf(url: string): string | undefined {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return undefined;
  }
}

/** Origini dei server consentiti dal permesso http:default della capability, Discord escluso. */
function capabilityServerOrigins(capability: HttpCapability): string[] {
  return capability.permissions
    .flatMap((permission) =>
      typeof permission === 'object' && permission.identifier === 'http:default' ? (permission.allow ?? []).map(({ url }) => url) : [],
    )
    .map(originOf)
    .filter((origin): origin is string => origin !== undefined && origin !== DISCORD_ORIGIN);
}

/**
 * Con un server non locale l'app compilata può chiamare solo gli indirizzi della capability HTTP: se l'origine di
 * VITE_CREW_API_URL non è fra quelle consentite, l'app non raggiungerebbe il server. Meglio fermarsi subito.
 */
export function assertServerAllowedByCapability(serverUrl: string, capability: HttpCapability): void {
  const allowedOrigins = capabilityServerOrigins(capability);
  const serverOrigin = originOf(serverUrl);
  if (serverOrigin && allowedOrigins.includes(serverOrigin)) return;
  throw new Error(
    `Build o avvio fermati: VITE_CREW_API_URL (${serverUrl}) non ha l'origine consentita dalla capability HTTP ` +
      `(${allowedOrigins.join(', ') || 'nessun server'}).\n` +
      'Se il server è cambiato, aggiorna src-tauri/capabilities/default.json con una PR; altrimenti correggi\n' +
      'VITE_CREW_API_URL in .env.production o nella variabile di GitHub Actions.',
  );
}
