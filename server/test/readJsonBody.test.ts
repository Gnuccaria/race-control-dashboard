import { describe, expect, it } from 'vitest';
import { readJsonBody, readJsonBodyOrNull, RequestBodyTooLargeError } from '../src/http/readJsonBody';

const URL_UNDER_TEST = 'https://race-control-api.test/crews';
const encoder = new TextEncoder();

/** Stream di prova: consegna i pezzi uno per pull e conta letture e annullamenti. */
function countingStream(chunks: readonly string[]) {
  const counters = { pulls: 0, cancelled: false };
  let index = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        counters.pulls += 1;
        const chunk = chunks[index];
        index += 1;
        if (chunk === undefined) controller.close();
        else controller.enqueue(encoder.encode(chunk));
      },
      cancel() {
        counters.cancelled = true;
      },
    },
    // Nessuna lettura anticipata: lo stream consegna un pezzo solo quando gli viene chiesto.
    { highWaterMark: 0 },
  );
  return { stream, counters };
}

function streamRequest(stream: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) {
  return new Request(URL_UNDER_TEST, { method: 'POST', body: stream, duplex: 'half', headers } as RequestInit);
}

/** Corpo di testo con il suo Content-Length (Node non lo aggiunge da solo a una Request). */
function textRequest(body: string, headers: Record<string, string> = {}) {
  return new Request(URL_UNDER_TEST, { method: 'POST', body, headers: { 'Content-Length': String(encoder.encode(body).byteLength), ...headers } });
}

describe('readJsonBody', () => {
  it('legge un corpo JSON entro il limite, con Content-Length', async () => {
    await expect(readJsonBody(textRequest('{"name":"Team Lime"}'), 100)).resolves.toEqual({ name: 'Team Lime' });
  });

  it('legge un corpo JSON entro il limite in streaming, senza Content-Length', async () => {
    const { stream } = countingStream(['{"name":', '"Team Lime"}']);
    await expect(readJsonBody(streamRequest(stream), 100)).resolves.toEqual({ name: 'Team Lime' });
  });

  it('accetta un corpo lungo esattamente il limite e rifiuta un byte in più', async () => {
    const exact = JSON.stringify({ text: 'x'.repeat(40) });
    await expect(readJsonBody(textRequest(exact), exact.length)).resolves.toEqual({ text: 'x'.repeat(40) });
    await expect(readJsonBody(textRequest(exact), exact.length - 1)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it('accetta in streaming un corpo lungo esattamente il limite e rifiuta un byte in più', async () => {
    const exact = JSON.stringify({ text: 'x'.repeat(40) });
    await expect(readJsonBody(streamRequest(countingStream([exact.slice(0, 10), exact.slice(10)]).stream), exact.length)).resolves.toEqual({ text: 'x'.repeat(40) });
    await expect(readJsonBody(streamRequest(countingStream([exact.slice(0, 10), exact.slice(10)]).stream), exact.length - 1)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it('rifiuta un Content-Length oltre il limite senza leggere il corpo', async () => {
    const { stream, counters } = countingStream(['{}']);
    const request = streamRequest(stream, { 'Content-Length': '101' });

    await expect(readJsonBody(request, 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(counters.pulls).toBe(0);
    expect(request.bodyUsed).toBe(false);
  });

  it('senza Content-Length si ferma al primo pezzo oltre il limite e annulla lo stream', async () => {
    const { stream, counters } = countingStream(['x'.repeat(60), 'x'.repeat(60), 'x'.repeat(60), 'x'.repeat(60)]);

    await expect(readJsonBody(streamRequest(stream), 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(counters.pulls).toBe(2);
    expect(counters.cancelled).toBe(true);
  });

  it('con un Content-Length falso (più piccolo del corpo) vale il conteggio dei byte letti', async () => {
    const { stream, counters } = countingStream(['x'.repeat(80), 'x'.repeat(80), 'x'.repeat(80)]);

    await expect(readJsonBody(streamRequest(stream, { 'Content-Length': '10' }), 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(counters.pulls).toBe(2);
    expect(counters.cancelled).toBe(true);
  });

  it('conta i byte UTF-8, non i caratteri', async () => {
    // 40 «è» = 40 caratteri ma 80 byte, più le virgolette: oltre un limite di 60 byte.
    const accented = JSON.stringify('è'.repeat(40));
    expect(accented.length).toBeLessThan(60);
    await expect(readJsonBody(streamRequest(countingStream([accented]).stream), 60)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    await expect(readJsonBody(textRequest(accented), 60)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    await expect(readJsonBody(textRequest(accented), 82)).resolves.toBe('è'.repeat(40));
  });

  it.each(['abc', '-1', '1.5', ''])('ignora un Content-Length non valido (%j) e legge il corpo', async (contentLength) => {
    const { stream } = countingStream(['{"ok":true}']);
    await expect(readJsonBody(streamRequest(stream, { 'Content-Length': contentLength }), 100)).resolves.toEqual({ ok: true });
  });

  it.each(['abc', '-1', '1.5'])('con un Content-Length non valido (%j) conta comunque i byte', async (contentLength) => {
    const { stream } = countingStream(['x'.repeat(80), 'x'.repeat(80)]);
    await expect(readJsonBody(streamRequest(stream, { 'Content-Length': contentLength }), 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it('restituisce undefined per corpo vuoto, assente, JSON non valido o troncato', async () => {
    await expect(readJsonBody(textRequest(''), 100)).resolves.toBeUndefined();
    await expect(readJsonBody(new Request(URL_UNDER_TEST, { method: 'POST' }), 100)).resolves.toBeUndefined();
    await expect(readJsonBody(textRequest('{non json'), 100)).resolves.toBeUndefined();
    await expect(readJsonBody(streamRequest(countingStream(['{"name":', '"Team']).stream), 100)).resolves.toBeUndefined();
  });

  it('decodifica UTF-8 non valido con il carattere di sostituzione, come request.text()', async () => {
    const invalidUtf8 = new Uint8Array([0x22, 0xff, 0x22]);
    await expect(readJsonBody(new Request(URL_UNDER_TEST, { method: 'POST', body: invalidUtf8 }), 100)).resolves.toBe('�');
  });

  it('accetta un Content-Length uguale al limite e rifiuta subito quello di un byte in più', async () => {
    const exact = JSON.stringify({ text: 'x'.repeat(40) });
    const accepted = countingStream([exact]);
    await expect(readJsonBody(streamRequest(accepted.stream, { 'Content-Length': String(exact.length) }), exact.length)).resolves.toEqual({ text: 'x'.repeat(40) });
    const rejected = countingStream([exact]);
    await expect(readJsonBody(streamRequest(rejected.stream, { 'Content-Length': String(exact.length + 1) }), exact.length)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(rejected.counters.pulls).toBe(0);
  });

  it('un errore dello stream non è un corpo troppo grande: readJsonBodyOrNull lo trasforma in null, come prima', async () => {
    const failing = () =>
      streamRequest(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.error(new Error('connessione interrotta'));
          },
        }),
      );
    const readError = await readJsonBody(failing(), 100).catch((error: unknown) => error);
    expect(readError).toBeInstanceOf(Error);
    expect(readError).not.toBeInstanceOf(RequestBodyTooLargeError);
    await expect(readJsonBodyOrNull(failing(), 100)).resolves.toBeNull();
  });

  it('readJsonBodyOrNull lascia passare il corpo troppo grande e, come readJsonBody, undefined per il JSON non valido', async () => {
    await expect(readJsonBodyOrNull(textRequest('x'.repeat(101)), 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    await expect(readJsonBodyOrNull(streamRequest(countingStream(['x'.repeat(80), 'x'.repeat(80)]).stream), 100)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    await expect(readJsonBodyOrNull(textRequest('{non json'), 100)).resolves.toBeUndefined();
    await expect(readJsonBodyOrNull(textRequest('{"ok":true}'), 100)).resolves.toEqual({ ok: true });
  });
});
