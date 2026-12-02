import { resolveDiscordIds } from './appServerMode';

/**
 * Configurazione del login con Discord. Sono identificativi pubblici, non segreti:
 * l'app usa il flusso PKCE per client pubblici e non contiene alcun client secret.
 *
 * ID del server e dei ruoli: da VITE_DISCORD_* (server Discord di prova con `npm run desktop:dev:local`),
 * altrimenti quelli del server vero (installer e `npm run desktop:dev:online`). Regole in appServerMode.ts.
 */
const discordIds = resolveDiscordIds(import.meta.env);

export const DISCORD_CONFIG = {
  /** Developer Portal → Informazioni generali → ID applicazione. Lo stesso anche in locale (applicazione vera, opzione A). */
  applicationId: '1570595596836937748',
  /** Server in cui si verifica il ruolo. */
  guildId: discordIds.guildId,
  /** Ruolo Organizzazione: Gestisci campionato (e accesso all'app). */
  organizationRoleId: discordIds.organizationRoleId,
  /** Ruolo Direttore Gara: Strumenti pre-gara e strumenti della Direzione Gara (e accesso all'app). */
  raceControlRoleId: discordIds.raceControlRoleId,
  /** Ruolo Commissari Sportivi: strumenti dei Commissari Sportivi (e accesso all'app). */
  stewardsRoleId: discordIds.stewardsRoleId,
  /** Deve coincidere con il reindirizzamento registrato nel Developer Portal (OAuth2 → Reindirizzamenti). */
  redirectPort: 47823,
  redirectPath: '/discord/callback',
  /** identify: profilo (nome e avatar) · guilds.members.read: ruoli nel server. */
  scopes: ['identify', 'guilds.members.read'],
} as const;

export const DISCORD_REDIRECT_URI = `http://127.0.0.1:${DISCORD_CONFIG.redirectPort}${DISCORD_CONFIG.redirectPath}`;
