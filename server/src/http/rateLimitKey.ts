import type { Env, RateLimiter } from '../env';

/**
 * Chiave e conteggio dei limiti di frequenza, senza risposte HTTP: li usano sia il controllo prima di instradare
 * (rateLimit.ts) sia le verifiche verso Discord (guildMemberLookup.ts, accesso al sito).
 */

/** Chiave usata quando la richiesta non ha CF-Connecting-IP (fuori da Cloudflare): un unico contatore comune. */
const SHARED_CLIENT_KEY = 'senza-ip';

/**
 * Rete IPv6 /64 di un indirizzo (le prime quattro parti, con `::` espanso): una connessione IPv6 ha di solito
 * un'intera rete, quindi si conta per rete, come per un indirizzo IPv4. Un indirizzo non leggibile resta com'è.
 */
function ipv6NetworkOf(address: string): string {
  const halves = address.toLowerCase().split('::');
  if (halves.length > 2) return address;
  const [head = '', tail] = halves;
  const headParts = head === '' ? [] : head.split(':');
  const tailParts = tail === undefined || tail === '' ? [] : tail.split(':');
  const missing = 8 - headParts.length - tailParts.length;
  const parts = tail === undefined ? headParts : [...headParts, ...Array<string>(Math.max(missing, 0)).fill('0'), ...tailParts];
  if (parts.length < 4 || parts.slice(0, 4).some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return address;
  return `${parts
    .slice(0, 4)
    .map((part) => part.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/**
 * Chiave del limite: solo da CF-Connecting-IP, che su Cloudflare scrive la rete di Cloudflare (IPv4 intero, IPv6
 * per rete /64). Le intestazioni che può scrivere il client (X-Forwarded-For, X-Real-IP, True-Client-IP,
 * Forwarded) non si leggono mai.
 */
export function clientKeyOf(request: Request): string {
  const address = request.headers.get('CF-Connecting-IP')?.trim();
  if (!address) return SHARED_CLIENT_KEY;
  return address.includes(':') ? ipv6NetworkOf(address) : address;
}

/** true se la richiesta è entro la soglia; anche senza limitatore, o se il limitatore dà errore (con un avviso, senza la chiave). */
export async function isWithinLimit(limiter: RateLimiter | undefined, key: string, limitName: string): Promise<boolean> {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch (limiterError) {
    const reason = limiterError instanceof Error ? `${limiterError.name}: ${limiterError.message}` : 'errore sconosciuto';
    console.warn(`Limite di frequenza ${limitName} non disponibile (${reason}): richiesta lasciata passare`);
    return true;
  }
}

/** Limitatore e chiave del limite delle verifiche verso Discord; senza limitatore la verifica non si conta. */
export interface DiscordCheckLimit {
  readonly limiter?: RateLimiter;
  readonly key: string;
}

export const discordCheckLimitOf = (request: Request, env: Env): DiscordCheckLimit => ({ limiter: env.RATE_LIMIT_DISCORD_CHECKS, key: clientKeyOf(request) });

/** true se la verifica verso Discord è entro la soglia (e in quel caso la conta). */
export const isDiscordCheckAllowed = ({ limiter, key }: DiscordCheckLimit) => isWithinLimit(limiter, key, 'RATE_LIMIT_DISCORD_CHECKS');
