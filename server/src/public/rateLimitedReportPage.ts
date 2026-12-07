import { RATE_LIMIT_RETRY_AFTER_SECONDS } from '../http/jsonResponse';

/**
 * Pagina HTML del 429 del referto PDF: il referto si apre nel browser, che mostrerebbe un JSON. I testi stanno qui,
 * nel server, perché il PDF ha solo italiano e inglese, mentre questa pagina segue le quattro lingue del sito
 * (stesso testo di messages.serverErrors['too-many-requests'] in src/i18n/messages/).
 */

const PAGE_TEXTS = {
  it: { title: 'Troppe richieste', message: 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.' },
  en: { title: 'Too many requests', message: 'Too many requests from this network in a short time: wait a minute and try again.' },
  fr: { title: 'Trop de requêtes', message: 'Trop de requêtes en peu de temps depuis ce réseau : attendez une minute et réessayez.' },
  de: { title: 'Zu viele Anfragen', message: 'Zu viele Anfragen aus diesem Netzwerk in kurzer Zeit: Warte eine Minute und versuche es erneut.' },
} as const;

type PageLanguage = keyof typeof PAGE_TEXTS;

const isPageLanguage = (value: string): value is PageLanguage => Object.hasOwn(PAGE_TEXTS, value);

/** Lingua da ?lang (it, en, fr, de; anche «fr-CH»); italiano se manca o non è valida. */
function readPageLanguage(rawValue: string | null): PageLanguage {
  const language = rawValue?.trim().toLowerCase().slice(0, 2) ?? '';
  return isPageLanguage(language) ? language : 'it';
}

export function rateLimitedReportResponse(request: Request): Response {
  const language = readPageLanguage(new URL(request.url).searchParams.get('lang'));
  const { title, message } = PAGE_TEXTS[language];
  const html = `<!DOCTYPE html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 36rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5">
<h1>${title}</h1>
<p>${message}</p>
</body>
</html>
`;
  return new Response(html, {
    status: 429,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(RATE_LIMIT_RETRY_AFTER_SECONDS) },
  });
}
