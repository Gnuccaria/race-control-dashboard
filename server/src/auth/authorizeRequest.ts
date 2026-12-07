import type { Env } from '../env';
import { errorResponse, tooManyRequestsResponse } from '../http/jsonResponse';
import { discordCheckLimitOf } from '../http/rateLimit';
import { readPlausibleBearerToken } from './bearerTokenShape';
import { type AppAccess, checkDiscordMembership, type MembershipCheck } from './discordMembership';

/** Verifica del token dell'app; la richiesta serve a contare le verifiche verso Discord per IP. */
export type MembershipChecker = (accessToken: string, env: Env, request?: Request) => Promise<MembershipCheck>;

/** Verifica verso Discord con i dati di env; fetchFromDiscord è iniettabile per i test (senza, il fetch globale al momento della chiamata). */
export const createDiscordMembershipChecker =
  (fetchFromDiscord?: typeof fetch): MembershipChecker =>
  (accessToken, env, request) =>
    checkDiscordMembership(
      accessToken,
      {
        applicationId: env.DISCORD_APPLICATION_ID,
        guildId: env.DISCORD_GUILD_ID,
        organizationRoleId: env.DISCORD_ORGANIZATION_ROLE_ID,
        raceControlRoleId: env.DISCORD_REQUIRED_ROLE_ID,
        stewardsRoleId: env.DISCORD_STEWARDS_ROLE_ID,
        botToken: env.DISCORD_BOT_TOKEN,
        discordCheckLimit: request ? discordCheckLimitOf(request, env) : undefined,
      },
      fetchFromDiscord,
    );

export const checkMembershipWithDiscord: MembershipChecker = createDiscordMembershipChecker();

/**
 * Chi può usare un endpoint: organization = ruolo Organizzazione (Gestisci campionato), raceControl = ruolo
 * Direttore Gara, stewards = ruolo Commissari Sportivi; un elenco = uno qualsiasi di quei ruoli; any = uno
 * qualsiasi dei ruoli dell'app (es. leggere equipaggi e gare, che servono a tutti).
 */
export type RequiredAccess = keyof AppAccess | readonly (keyof AppAccess)[] | 'any';

const hasAccess = (access: AppAccess, required: RequiredAccess): boolean =>
  required === 'any' ? true : typeof required === 'string' ? access[required] : required.some((key) => access[key]);

export interface AuthorizedUser {
  readonly discordUserId: string;
}

/**
 * Primo controllo di ogni richiesta dell'app: utente Discord autenticato con il ruolo richiesto dall'endpoint.
 * Restituisce l'utente oppure la risposta di errore già pronta.
 */
export async function authorizeRequest(
  request: Request,
  env: Env,
  checkMembership: MembershipChecker,
  requiredAccess: RequiredAccess = 'organization',
): Promise<AuthorizedUser | Response> {
  const accessToken = readPlausibleBearerToken(request);
  if (!accessToken) return errorResponse(401, 'not-signed-in');

  const membership = await checkMembership(accessToken, env, request);
  if (membership.status === 'invalid-token') return errorResponse(401, 'not-signed-in');
  if (membership.status === 'missing-role') return errorResponse(403, 'missing-role');
  if (membership.status === 'discord-unavailable') return errorResponse(503, 'discord-unavailable');
  if (membership.status === 'rate-limited') return tooManyRequestsResponse();
  if (!hasAccess(membership.access, requiredAccess)) return errorResponse(403, 'missing-role');
  return { discordUserId: membership.discordUserId };
}

/**
 * Gestore di un endpoint dell'app protetto da ruolo: controlla prima utente e ruolo (authorizeRequest) e solo allora
 * chiama handle con l'utente verificato; altrimenti risponde con l'errore. Gli altri argomenti (id dall'indirizzo)
 * passano invariati.
 */
export function withAccess<Args extends unknown[]>(
  checkMembership: MembershipChecker,
  requiredAccess: RequiredAccess,
  handle: (authorization: AuthorizedUser, request: Request, env: Env, ...args: Args) => Promise<Response>,
): (request: Request, env: Env, ...args: Args) => Promise<Response> {
  return async (request, env, ...args) => {
    const authorization = await authorizeRequest(request, env, checkMembership, requiredAccess);
    if (authorization instanceof Response) return authorization;
    return handle(authorization, request, env, ...args);
  };
}
