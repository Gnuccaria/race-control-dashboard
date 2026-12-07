/** Pagina iniziale del sito: dove si torna quando la pagina di ritorno non è accettabile. */
const SITE_HOME_PATH = '/';

const LAST_C0_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;

/** Barre rovesciate e caratteri di controllo (U+0000–U+001F, U+007F): mai in una pagina di ritorno. */
function hasForbiddenCharacter(text: string): boolean {
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (character === '\\' || code <= LAST_C0_CONTROL_CODE || code === DELETE_CODE) return true;
  }
  return false;
}

/** Comincia con una sola «/»: percorso del sito, non indirizzo verso un altro dominio. */
const startsWithSingleSlash = (text: string) => text.startsWith('/') && !text.startsWith('//');

/**
 * Pagina del sito dove tornare dopo l'accesso. Accetta solo percorsi interni del sito (una sola «/» iniziale),
 * letti come li legge il browser; restituisce percorso, query e «#…» dell'indirizzo letto, mai il testo originale,
 * e ricontrolla anche quello. In ogni altro caso (compreso un valore salvato che non è testo) la pagina iniziale.
 */
export function internalReturnPath(returnTo: unknown, siteOrigin: string): string {
  if (typeof returnTo !== 'string' || !startsWithSingleSlash(returnTo) || hasForbiddenCharacter(returnTo)) return SITE_HOME_PATH;
  try {
    const url = new URL(returnTo, siteOrigin);
    const path = `${url.pathname}${url.search}${url.hash}`;
    return url.origin === siteOrigin && startsWithSingleSlash(path) ? path : SITE_HOME_PATH;
  } catch {
    return SITE_HOME_PATH;
  }
}
