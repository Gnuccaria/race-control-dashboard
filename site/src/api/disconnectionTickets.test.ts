import { afterEach, describe, expect, it, vi } from 'vitest';
import { crewLoadProblemOf, fetchMyTickets, type TicketRequestProblem } from './disconnectionTickets';

/** Risposta unica del server finto a ogni richiesta. */
function replyWith(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(body === undefined ? '' : JSON.stringify(body), { status }))));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ticket del sito: risposte 429', () => {
  it('troppe richieste dalla rete (too-many-requests) → problema too-many-requests', async () => {
    replyWith(429, { error: { code: 'too-many-requests' } });
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'too-many-requests' });
  });

  it('troppi ticket aperti (too-many-tickets) → come oggi', async () => {
    replyWith(429, { error: { code: 'too-many-tickets' } });
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'too-many-tickets' });
  });

  it('429 senza codice → unavailable, non «troppi ticket»', async () => {
    replyWith(429, undefined);
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'unavailable' });
  });

  it('429 con un codice sconosciuto → unavailable', async () => {
    replyWith(429, { error: { code: 'altro' } });
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'unavailable' });
  });
});

describe('lettura dell\'equipaggio: problema mostrato nel modulo', () => {
  it.each([
    ['too-many-requests', 'too-many-requests'],
    ['no-crew-role', 'no-crew-role'],
    ['multiple-crew-roles', 'multiple-crew-roles'],
    ['crew-not-found', 'crew-not-found'],
    ['bot-unavailable', 'bot-unavailable'],
    ['not-found', 'server-outdated'],
    ['unavailable', 'unavailable'],
    ['invalid', 'unavailable'],
    ['too-many-tickets', 'unavailable'],
  ] as const satisfies readonly (readonly [TicketRequestProblem, string])[])('%s → %s', (problem, expected) => {
    expect(crewLoadProblemOf(problem)).toBe(expected);
  });
});

describe('corpo troppo grande (413)', () => {
  it('413 request-too-large → problema request-too-large', async () => {
    replyWith(413, { error: { code: 'request-too-large' } });
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'request-too-large' });
  });

  it('413 senza codice → unavailable, come prima', async () => {
    replyWith(413, undefined);
    expect(await fetchMyTickets('token')).toEqual({ isSuccess: false, problem: 'unavailable' });
  });
});
