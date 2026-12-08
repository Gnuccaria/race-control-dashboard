/** Un equipaggio sta in poche decine di byte: richieste più grandi sono sospette. */
const MAX_REQUEST_BODY_BYTES = 2048;
/** Gara con classifica piena e cambi pilota (fino a 5 × 14 righe con le note). */
export const MAX_RACE_BODY_BYTES = 65_536;
/** Campionato con tutte le vetture del catalogo e le impostazioni di sessione di gara e qualifica. */
export const MAX_CHAMPIONSHIP_BODY_BYTES = 32_768;
/** Penalità con motivazione lunga (fino a 2000 caratteri, anche accentati). */
export const MAX_PENALTY_BODY_BYTES = 16_384;

/** Corpo della richiesta più grande del limite della rotta: `respond` (app.ts) lo trasforma in 413 request-too-large. */
export class RequestBodyTooLargeError extends Error {
  constructor() {
    super('Corpo della richiesta oltre il limite');
    this.name = 'RequestBodyTooLargeError';
  }
}

/** Content-Length valido (solo cifre); altrimenti null e conta solo la lettura. */
function declaredContentLength(request: Request): number | null {
  const header = request.headers.get('Content-Length');
  return header !== null && /^\d+$/.test(header) ? Number(header) : null;
}

/**
 * Corpo JSON della richiesta; undefined se vuoto o non valido.
 * Oltre maxBytes lancia RequestBodyTooLargeError: subito se lo dichiara Content-Length, altrimenti appena i byte
 * letti superano il limite, annullando la lettura del resto.
 */
export async function readJsonBody(request: Request, maxBytes = MAX_REQUEST_BODY_BYTES): Promise<unknown> {
  const contentLength = declaredContentLength(request);
  if (contentLength !== null && contentLength > maxBytes) throw new RequestBodyTooLargeError();
  if (!request.body) return undefined;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      // L'esito resta il 413 anche se l'annullamento dello stream non riesce.
      await reader.cancel().catch(() => undefined);
      throw new RequestBodyTooLargeError();
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    // Senza `fatal`, come request.text(): l'UTF-8 non valido diventa il carattere di sostituzione.
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Come readJsonBody, ma un corpo non leggibile diventa null (le rotte che lo trattano come dati non validi);
 * il corpo troppo grande resta un errore, così risponde sempre 413.
 */
export function readJsonBodyOrNull(request: Request, maxBytes?: number): Promise<unknown> {
  return readJsonBody(request, maxBytes).catch((readError: unknown) => {
    if (readError instanceof RequestBodyTooLargeError) throw readError;
    return null;
  });
}
