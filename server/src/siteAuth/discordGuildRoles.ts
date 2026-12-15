import type { Env } from '../env';
import { fetchWithDiscordRetry } from '../discord/discordRateLimit';
import type { DiscordFetch } from './siteDiscordAuth';

/**
 * Ruoli del server Discord della lega, letti dal bot "Michael Masi" (token DISCORD_BOT_TOKEN, segreto su
 * Cloudflare): con l'accesso dell'utente Discord si hanno solo gli ID dei suoi ruoli, i nomi li legge solo un
 * bot presente nel server. Nessun permesso speciale: basta che il bot sia nel server.
 * Servono all'Organizzazione per scegliere il ruolo da collegare a un equipaggio; restano in memoria 5 minuti.
 * Il riconoscimento dell'equipaggio di chi scrive dal sito non li usa: conta solo l'ID collegato.
 */

const DISCORD_API_URL = 'https://discord.com/api/v10';
const GUILD_ROLES_TTL_MS = 5 * 60 * 1000;

export interface GuildRole {
  readonly id: string;
  readonly name: string;
}

interface DiscordRole extends GuildRole {
  readonly managed?: boolean;
}

const roleNameCollator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });

let cachedRoles: { readonly guildId: string; readonly roles: readonly GuildRole[]; readonly expiresAt: number } | null = null;

/**
 * Ruoli assegnabili a un equipaggio, ordinati per nome: senza @everyone (ha l'ID del server) né i ruoli
 * gestiti da Discord (bot, integrazioni), che non si danno a mano.
 * null se il bot non è configurato, non è nel server o Discord non risponde.
 */
export async function fetchGuildRoles(discordFetch: DiscordFetch, env: Env): Promise<readonly GuildRole[] | null> {
  if (cachedRoles && cachedRoles.guildId === env.DISCORD_GUILD_ID && cachedRoles.expiresAt > Date.now()) return cachedRoles.roles;
  if (!env.DISCORD_BOT_TOKEN) {
    console.error('DISCORD_BOT_TOKEN mancante: impossibile leggere i ruoli del server Discord');
    return null;
  }
  let response: Response;
  try {
    response = await fetchWithDiscordRetry(discordFetch, `${DISCORD_API_URL}/guilds/${env.DISCORD_GUILD_ID}/roles`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
  } catch {
    return null;
  }
  if (!response.ok) {
    console.error(`Ruoli del server non leggibili dal bot (${response.status}): il bot è nel server e il token è giusto?`);
    return null;
  }
  const discordRoles = (await response.json().catch(() => null)) as DiscordRole[] | null;
  if (!Array.isArray(discordRoles)) {
    console.error('Ruoli del server: risposta di Discord non valida');
    return null;
  }
  const roles = discordRoles
    .filter((role) => role.id !== env.DISCORD_GUILD_ID && !role.managed)
    .map((role) => ({ id: role.id, name: role.name }))
    .sort((first, second) => roleNameCollator.compare(first.name, second.name));
  cachedRoles = { guildId: env.DISCORD_GUILD_ID, roles, expiresAt: Date.now() + GUILD_ROLES_TTL_MS };
  return roles;
}

/** Solo per i test. */
export function clearGuildRoleNamesForTests() {
  cachedRoles = null;
}
