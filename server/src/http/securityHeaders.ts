/**
 * Intestazioni di sicurezza di sito e Worker (spec docs/specs/capability-e-csp.md, criteri 6–12).
 * Le pagine e i file statici le ricevono da site/public/_headers, coerente con questi valori (server/test/siteHeaders.test.ts);
 * le risposte prodotte dal codice del Worker le ricevono da withSecurityHeaders, all'uscita di createApp.
 */

/**
 * Nome dell'intestazione CSP. Fase 1: solo segnalazione in console (Report-Only); fase 2: bloccante
 * (`Content-Security-Policy`), cambiando solo questa costante e site/public/_headers.
 */
export const CSP_HEADER_NAME = 'Content-Security-Policy-Report-Only';

export const CONTENT_TYPE_OPTIONS = 'nosniff';

/** Non `no-referrer`: l'embed di YouTube vuole il referrer per funzionare. */
export const REFERRER_POLICY = 'strict-origin-when-cross-origin';

/** CSP delle pagine del sito (criterio 7), uguale a quella di site/public/_headers. */
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://cdn.discordapp.com",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  'frame-src https://www.youtube-nocookie.com',
  "object-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Risposte del Worker (JSON, errori, 204, 304): nessuna risorsa da caricare, mai incorporate altrove. */
export const WORKER_CSP = "default-src 'none'; frame-ancestors 'none'";

/** Referto PDF: il sito lo incorpora con <object>, che segue frame-ancestors. */
export const REPORT_PDF_CSP = "frame-ancestors 'self'";

/** Pagina HTML del 429 del referto: ha uno stile in linea e compare nello stesso <object> del PDF. */
export const REPORT_RATE_LIMIT_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'";

const REPORT_PATH_PATTERN = /^\/public\/races\/\d{1,9}\/report\.pdf$/;

/** CSP di una risposta del Worker secondo la rotta: sul referto, la pagina HTML è il 429, il resto il PDF (o i suoi errori). */
export function workerCspFor(pathname: string, response: Response): string {
  if (!REPORT_PATH_PATTERN.test(pathname)) return WORKER_CSP;
  const isHtml = (response.headers.get('Content-Type') ?? '').toLowerCase().startsWith('text/html');
  return isHtml ? REPORT_RATE_LIMIT_PAGE_CSP : REPORT_PDF_CSP;
}

/**
 * Aggiunge nosniff, Referrer-Policy e la CSP della rotta senza toccare le intestazioni già presenti.
 * Se le intestazioni non si possono modificare (es. Response.redirect o risposte di fetch), ricrea la Response
 * con lo stesso corpo, senza leggerlo.
 */
export function withSecurityHeaders(request: Request, response: Response): Response {
  const securityHeaders: Record<string, string> = {
    'X-Content-Type-Options': CONTENT_TYPE_OPTIONS,
    'Referrer-Policy': REFERRER_POLICY,
    [CSP_HEADER_NAME]: workerCspFor(new URL(request.url).pathname, response),
  };
  const missing = Object.entries(securityHeaders).filter(([name]) => !response.headers.has(name));
  if (missing.length === 0) return response;
  try {
    for (const [name, value] of missing) response.headers.set(name, value);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [name, value] of missing) headers.set(name, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}
