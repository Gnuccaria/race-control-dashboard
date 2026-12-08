/** Codici di errore restituiti all'app: l'app li traduce in messaggi nella lingua dell'utente. */
export type ApiErrorCode =
  | 'not-signed-in'
  | 'missing-role'
  | 'discord-unavailable'
  | 'invalid-request'
  | 'request-too-large'
  | 'invalid-crew'
  | 'duplicate-crew-number'
  | 'duplicate-crew-name'
  | 'duplicate-crew-role'
  | 'crew-in-race-results'
  | 'invalid-race'
  | 'duplicate-race-round'
  | 'invalid-penalty'
  | 'invalid-ticket'
  | 'too-many-tickets'
  | 'too-many-requests'
  | 'tickets-closed'
  | 'ticket-already-resolved'
  | 'protest-already-reviewed'
  | 'protest-without-race'
  | 'no-crew-role'
  | 'multiple-crew-roles'
  | 'crew-not-found'
  | 'bot-unavailable'
  | 'invalid-protest'
  | 'too-many-protests'
  | 'invalid-video'
  | 'video-too-large'
  | 'video-already-uploaded'
  | 'upload-expired'
  | 'video-storage-unavailable'
  | 'youtube-already-added'
  | 'video-expired'
  | 'invalid-championship'
  | 'duplicate-championship-name'
  | 'championship-duration-in-use'
  | 'championship-has-races'
  | 'championship-car-in-use'
  | 'car-source-unreachable'
  | 'car-source-changed'
  | 'track-source-unreachable'
  | 'track-source-changed'
  | 'invalid-weather'
  | 'not-found'
  | 'method-not-allowed'
  | 'unexpected';

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Da dove arriva il referto servito: R2 (`hit`) o generato al momento (`miss`, anche senza R2). */
export type ReportCacheStatus = 'hit' | 'miss';

/**
 * Cache del referto nel browser e nella rete: si tiene, ma va sempre ricontrollato con l'ETag (impronta dei dati),
 * così una penalità modificata si vede subito e un referto invariato costa solo un 304.
 */
const REPORT_CACHE_CONTROL = 'public, no-cache';

/**
 * PDF per il sito pubblico, con l'impronta dei dati come ETag. Il nome del file vale sia per l'apertura
 * nella pagina sia per il download (ASCII semplice più la forma UTF-8 per gli accenti).
 */
export function publicPdfResponse(pdf: Uint8Array | ReadableStream, fileName: string, fingerprint: string, cacheStatus: ReportCacheStatus): Response {
  const asciiName = fileName.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/"/g, '');
  return new Response(pdf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': REPORT_CACHE_CONTROL,
      ETag: `"${fingerprint}"`,
      'X-Report-Cache': cacheStatus,
    },
  });
}

/** 304: il referto che il browser ha già (stessa impronta) è ancora quello giusto. */
export function notModifiedPdfResponse(fingerprint: string): Response {
  return new Response(null, { status: 304, headers: { 'Cache-Control': REPORT_CACHE_CONTROL, ETag: `"${fingerprint}"` } });
}

/**
 * Risposta per il sito pubblico: i risultati cambiano di rado, quindi browser e rete di Cloudflare
 * possono tenerla per un minuto (e servirla scaduta mentre la riaggiornano).
 */
export function publicJsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
    },
  });
}

export function errorResponse(status: number, code: ApiErrorCode, details?: unknown): Response {
  return jsonResponse(status, { error: { code, ...(details !== undefined && { details }) } });
}

/** Secondi da aspettare dopo un 429: i limiti di frequenza contano a finestre di 60 secondi. */
export const RATE_LIMIT_RETRY_AFTER_SECONDS = 60;

/** 429 too-many-requests, con l'attesa suggerita in Retry-After. */
export function tooManyRequestsResponse(): Response {
  const response = errorResponse(429, 'too-many-requests');
  response.headers.set('Retry-After', String(RATE_LIMIT_RETRY_AFTER_SECONDS));
  return response;
}
