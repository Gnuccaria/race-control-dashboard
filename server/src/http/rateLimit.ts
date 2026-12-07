import type { Env } from '../env';
import { rateLimitedReportResponse } from '../public/rateLimitedReportPage';
import { tooManyRequestsResponse } from './jsonResponse';
import { clientKeyOf, isWithinLimit } from './rateLimitKey';

/**
 * Limiti di frequenza per IP, contati dal binding Rate Limiting di Cloudflare (wrangler.jsonc, `ratelimits`).
 * Tre gruppi si decidono qui, prima di instradare la richiesta e prima di verificare il token: una richiesta
 * oltre la soglia non arriva a Discord. Il quarto limite (verifiche che chiamano davvero Discord) sta in
 * lookupGuildMember, dopo le memorie. Soglie e calcolo: docs/specs/protezione-sovraccarico.md.
 *
 * Se il binding manca o dà errore la richiesta passa: il limite protegge il server, non deve mai fermare la lega.
 */

export type RateLimitGroup = 'token-routes' | 'site-sign-in' | 'race-report' | 'none';

interface GroupRule {
  readonly method: string;
  readonly pattern: RegExp;
  readonly group: Exclude<RateLimitGroup, 'token-routes'>;
}

/** Rotte con un gruppo proprio; ogni altra rotta, anche nuova o inventata, è «rotte con token». */
const GROUP_RULES: readonly GroupRule[] = [
  { method: 'POST', pattern: /^\/public\/discord\/(?:session|refresh|sign-out)$/, group: 'site-sign-in' },
  { method: 'GET', pattern: /^\/public\/races\/\d{1,9}\/report\.pdf$/, group: 'race-report' },
  { method: 'GET', pattern: /^\/(?:health|public\/races|public\/disconnection-tickets\/availability)$/, group: 'none' },
  { method: 'GET', pattern: /^\/public\/races\/\d{1,9}$/, group: 'none' },
];

export function rateLimitGroupOf(method: string, pathname: string): RateLimitGroup {
  return GROUP_RULES.find((rule) => rule.method === method && rule.pattern.test(pathname))?.group ?? 'token-routes';
}

const LIMITER_BY_GROUP = {
  'token-routes': (env: Env) => ({ limiter: env.RATE_LIMIT_TOKEN_ROUTES, name: 'RATE_LIMIT_TOKEN_ROUTES' }),
  'site-sign-in': (env: Env) => ({ limiter: env.RATE_LIMIT_SITE_SIGN_IN, name: 'RATE_LIMIT_SITE_SIGN_IN' }),
  'race-report': (env: Env) => ({ limiter: env.RATE_LIMIT_RACE_REPORT, name: 'RATE_LIMIT_RACE_REPORT' }),
} as const;

/** null se la richiesta può proseguire, altrimenti il 429 già pronto (pagina HTML per il referto, JSON per il resto). */
export async function checkRateLimit(request: Request, env: Env): Promise<Response | null> {
  const group = rateLimitGroupOf(request.method, new URL(request.url).pathname);
  if (group === 'none') return null;
  const { limiter, name } = LIMITER_BY_GROUP[group](env);
  if (await isWithinLimit(limiter, clientKeyOf(request), name)) return null;
  return group === 'race-report' ? rateLimitedReportResponse(request) : tooManyRequestsResponse();
}
