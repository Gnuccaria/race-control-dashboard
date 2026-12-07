/**
 * Forma plausibile di un token Bearer, controllata prima di qualsiasi chiamata a Discord: un token che non può
 * essere di Discord riceve subito 401, senza consumare richieste verso Discord. Da 1 a 200 caratteri, solo lettere
 * ASCII, cifre e `. _ - ~ + / =`. Regola del solo server: app e sito ricevono il token da Discord.
 */
const MAX_BEARER_TOKEN_LENGTH = 200;
const BEARER_TOKEN_PATTERN = /^[A-Za-z0-9._~+/=-]+$/;

export const isPlausibleBearerToken = (token: string): boolean => token.length <= MAX_BEARER_TOKEN_LENGTH && BEARER_TOKEN_PATTERN.test(token);
