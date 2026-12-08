import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/env';
import { clearSiteMembersForTests } from '../src/siteAuth/siteDiscordAuth';
import { asOurApplication, createTestApp, createTestEnv, sendJson } from './support/testApp';

const SITE = 'https://race-control-api.test';

/** Stream di prova senza Content-Length: consegna i pezzi uno per pull. */
function chunkedRequest(path: string, chunks: readonly string[], headers: Record<string, string> = {}) {
  let index = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[index];
        index += 1;
        if (chunk === undefined) controller.close();
        else controller.enqueue(new TextEncoder().encode(chunk));
      },
    },
    { highWaterMark: 0 },
  );
  return new Request(`${SITE}${path}`, { method: 'POST', body, duplex: 'half', headers: { 'Content-Type': 'application/json', ...headers } } as RequestInit);
}

describe('corpo delle richieste oltre il limite', () => {
  let env: Env;

  beforeEach(() => {
    clearSiteMembersForTests();
    env = createTestEnv();
  });

  it('accesso al sito: 413 request-too-large senza chiamare Discord, con e senza Content-Length', async () => {
    const discordFetch = vi.fn(async () => new Response('{}', { status: 500 })) as unknown as typeof fetch;
    const handleRequest = createApp(undefined, asOurApplication(discordFetch, 'site-app-1'));
    const oversized = JSON.stringify({ code: 'code-member', codeVerifier: 'x'.repeat(5000), redirectUri: `${SITE}/accesso/discord` });

    const declared = await handleRequest(
      new Request(`${SITE}/public/discord/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': String(new TextEncoder().encode(oversized).byteLength), Origin: SITE }, body: oversized }),
      env,
    );
    expect(declared.status).toBe(413);
    expect(await declared.json()).toEqual({ error: { code: 'request-too-large' } });

    const streamed = await handleRequest(chunkedRequest('/public/discord/session', [oversized.slice(0, 3000), oversized.slice(3000)], { Origin: SITE }), env);
    expect(streamed.status).toBe(413);
    expect(await streamed.json()).toEqual({ error: { code: 'request-too-large' } });

    expect(discordFetch).not.toHaveBeenCalled();
  });

  it('disponibilità dei ticket: un corpo troppo grande è 413, non un errore di convalida', async () => {
    const handleRequest = createTestApp();
    const response = await handleRequest(sendJson('PUT', '/disconnection-tickets/availability', { isOpen: false, padding: 'x'.repeat(3000) }, 'token-race-control'), env);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: { code: 'request-too-large' } });
  });

  it('il 413 finisce nei log con il suo codice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handleRequest = createTestApp();
    await handleRequest(sendJson('PUT', '/disconnection-tickets/availability', { isOpen: false, padding: 'x'.repeat(3000) }, 'token-race-control'), env);

    expect(warn).toHaveBeenCalledWith('PUT /disconnection-tickets/availability → 413 request-too-large');
    warn.mockRestore();
  });

  it('un corpo entro il limite ma non JSON risponde come prima', async () => {
    const handleRequest = createTestApp();
    const response = await handleRequest(sendJson('POST', '/crews', '{non json', 'token-director'), env);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'invalid-request' } });
  });
});
