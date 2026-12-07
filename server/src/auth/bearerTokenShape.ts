/**
 * Forma plausibile di un token Bearer, controllata prima di qualsiasi chiamata a Discord: un token che non può
 * essere di Discord riceve subito 401, senza consumare richieste verso Discord. Da 1 a 200 caratteri, solo lettere
 * ASCII, cifre e `. _ - ~ + / =`. Regola del solo server: app e sito ricevono il token da Discord.
 */
const MAX_BEARER_TOKEN_LENGTH = 200;
const BEARER_TOKEN_PATTERN = /^[A-Za-z0-9._~+/=-]+$/;

export const isPlausibleBearerToken = (token: string): boolean => token.length <= MAX_BEARER_TOKEN_LENGTH && BEARER_TOKEN_PATTERN.test(token);

/**
 * Token Bearer della richiesta, comune ad app e sito: tutto quello che segue «Bearer ». Null se manca o se la sua
 * forma non può essere di Discord: chi chiama risponde 401 senza interrogare Discord.
 */
export function readPlausibleBearerToken(request: Request): string | null {
  const authorizationHeader = request.headers.get('Authorization') ?? '';
  if (!authorizationHeader.startsWith('Bearer ')) return null;
  const token = authorizationHeader.slice('Bearer '.length);
  return isPlausibleBearerToken(token) ? token : null;
}
