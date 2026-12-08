import { act, renderHook } from '@testing-library/react';
import type { SiteUserProfile } from '@shared/siteAuth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Accesso al sito con il codice too-many-requests (troppe richieste dalla stessa rete): si mostra il suo testo,
 * durante il rinnovo i token restano e si resta entrati (come con discord-unavailable) e all'apertura non si riprova.
 */

const TOKENS_KEY = 'race-control-site-discord-tokens';
const PENDING_KEY = 'race-control-site-discord-pending';
const NOW = Date.parse('2026-12-07T12:00:00Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const PROFILE: SiteUserProfile = { id: '42', username: 'pilota', displayName: 'Pilota', avatarUrl: 'https://cdn.example/avatar.png' };
const TOO_MANY = { status: 429, body: { error: { code: 'too-many-requests' } } };

/** Server finto: ogni richiesta riceve la risposta dell'endpoint; si registrano gli endpoint chiamati. */
function fakeServer(replies: Partial<Record<string, { status: number; body: unknown }>>) {
  const endpoints: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const endpoint = url.replace('/public/discord/', '');
      endpoints.push(endpoint);
      const reply = replies[endpoint];
      if (!reply) return Promise.reject(new Error(`Richiesta inattesa a ${url}`));
      return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status }));
    }),
  );
  return endpoints;
}

const tokens = (expiresInMs: number) => ({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: NOW + expiresInMs });
const readTokens = () => JSON.parse(localStorage.getItem(TOKENS_KEY) ?? 'null') as unknown;

async function loadStore() {
  vi.resetModules();
  return import('./siteAuthStore');
}

function currentState(store: Awaited<ReturnType<typeof loadStore>>) {
  const { result, unmount } = renderHook(() => store.useSiteAuth());
  const value = result.current;
  unmount();
  return value;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  window.history.replaceState(null, '', '/');
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('accesso al sito: too-many-requests', () => {
  it('rinnovo all\'apertura con too-many-requests e token ancora valido: rilegge il profilo ed entra, token conservati', async () => {
    const store = await loadStore();
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens(MINUTE)));
    const endpoints = fakeServer({ refresh: TOO_MANY, me: { status: 200, body: { profile: PROFILE } } });
    await store.restoreSiteSession();
    expect(endpoints).toEqual(['refresh', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(tokens(MINUTE));
  });

  it('rinnovo all\'apertura con too-many-requests e token già scaduto: i token restano e si mostra il suo errore', async () => {
    const store = await loadStore();
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens(-MINUTE)));
    const endpoints = fakeServer({ refresh: TOO_MANY });
    await store.restoreSiteSession();
    expect(endpoints).toEqual(['refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'too-many-requests' });
    expect(readTokens()).toEqual(tokens(-MINUTE));
  });

  it('rinnovo prima di una richiesta con too-many-requests e token ancora valido: il vecchio token, entrato, token invariati', async () => {
    const store = await loadStore();
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens(2 * DAY)));
    fakeServer({ me: { status: 200, body: { profile: PROFILE } } });
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });

    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens(MINUTE)));
    fakeServer({ refresh: TOO_MANY });
    let accessToken: string | null = 'non letto';
    await act(async () => {
      accessToken = await store.getFreshSiteAccessToken();
    });
    expect(accessToken).toBe('old-access');
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(tokens(MINUTE));
  });

  it('profilo all\'apertura con too-many-requests: un solo tentativo, i token restano', async () => {
    const store = await loadStore();
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens(7 * DAY)));
    const endpoints = fakeServer({ me: TOO_MANY });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(10_000);
    await restoring;
    expect(endpoints).toEqual(['me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'too-many-requests' });
    expect(readTokens()).toEqual(tokens(7 * DAY));
  });

  it('scambio del codice con too-many-requests: esito con quel codice, nessun token salvato', async () => {
    const store = await loadStore();
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 'expected-state', codeVerifier: 'verifier', returnTo: '/' }));
    fakeServer({ session: TOO_MANY });
    const result = await store.completeSignIn(new URLSearchParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: false, errorCode: 'too-many-requests' });
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'too-many-requests' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });
});
