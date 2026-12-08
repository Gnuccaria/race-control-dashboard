import { act, renderHook } from '@testing-library/react';
import { SITE_DISCORD_APPLICATION_ID, SITE_DISCORD_CALLBACK_PATH, type SiteSession, type SiteUserProfile } from '@shared/siteAuth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveCodeChallenge } from '@/features/auth/model/pkce';

/**
 * Test di caratterizzazione dell'accesso al sito (Fase 5, PR 2): fotografano il comportamento di oggi, compresi i
 * casi che sembrano sospetti (segnati con «SOSPETTO» e annotati nel backlog). Non dicono come dovrebbe funzionare.
 *
 * Si simula solo fetch: le chiamate passano davvero da siteAuthApi, così si prova anche la traduzione delle risposte
 * del server in codici d'errore. Lo store tiene lo stato nel modulo: ogni test ne carica una copia nuova.
 */

const TOKENS_KEY = 'race-control-site-discord-tokens';
const PENDING_KEY = 'race-control-site-discord-pending';
const NOW = Date.parse('2026-12-04T12:00:00Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const PROFILE: SiteUserProfile = { id: '42', username: 'pilota', displayName: 'Pilota', avatarUrl: 'https://cdn.example/avatar.png' };
const RENEWED_PROFILE: SiteUserProfile = { ...PROFILE, displayName: 'Pilota rinnovato' };

const storedTokens = (expiresInMs: number) => ({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: NOW + expiresInMs });
const renewedSession: SiteSession = { profile: RENEWED_PROFILE, accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: NOW + 7 * DAY };

type Endpoint = 'me' | 'refresh' | 'session' | 'sign-out';
interface FakeReply {
  readonly status: number;
  readonly body?: unknown;
}
const ok = (body: unknown): FakeReply => ({ status: 200, body });
const serverError = (status: number, code: string): FakeReply => ({ status, body: { error: { code } } });
const NETWORK_FAILURE = 'network-failure';
/** Risposta che non arriva mai: la richiesta finisce solo se viene interrotta con il suo AbortSignal. */
const HANGING = 'hanging';

/** Richieste a endpoint senza risposte previste: il test fallisce nominandole (anche se nel frattempo scade). */
let unexpectedRequests: string[] = [];

/** Risposte in coda per ogni endpoint (l'ultima si ripete); le richieste ricevute si registrano. */
function fakeServer(replies: Partial<Record<Endpoint, readonly (FakeReply | typeof NETWORK_FAILURE | typeof HANGING)[]>>, onRequest?: (endpoint: Endpoint) => void) {
  const requests: { endpoint: Endpoint; method: string; authorization: string | null; body: unknown }[] = [];
  /** Segnale di interruzione di ogni richiesta, nello stesso ordine di requests. */
  const signals: (AbortSignal | null)[] = [];
  const queues = new Map(Object.entries(replies).map(([endpoint, list]) => [endpoint, [...list]]));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const endpoint = url.replace('/public/discord/', '') as Endpoint;
      const headers = new Headers(init.headers);
      requests.push({ endpoint, method: init.method ?? 'GET', authorization: headers.get('Authorization'), body: init.body ? JSON.parse(init.body as string) : null });
      signals.push(init.signal ?? null);
      onRequest?.(endpoint);
      const queue = queues.get(endpoint) ?? [];
      const reply = queue[0];
      if (!reply) {
        unexpectedRequests.push(url);
        return Promise.reject(new Error(`Richiesta inattesa a ${url}`));
      }
      if (queue.length > 1) queue.shift();
      if (reply === NETWORK_FAILURE) return Promise.reject(new TypeError('Failed to fetch'));
      if (reply === HANGING) {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Richiesta interrotta', 'AbortError')));
        });
      }
      if (reply.status === 204) return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), { status: reply.status }));
    }),
  );
  return { requests, signals, endpoints: () => requests.map((request) => request.endpoint) };
}

const readTokens = () => JSON.parse(localStorage.getItem(TOKENS_KEY) ?? 'null') as unknown;
const saveTokens = (tokens: unknown) => localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));

async function loadStore() {
  vi.resetModules();
  return import('./siteAuthStore');
}
type Store = Awaited<ReturnType<typeof loadStore>>;

/** Stato attuale dello store, letto con il suo hook. */
function currentState(store: Store) {
  const { result, unmount } = renderHook(() => store.useSiteAuth());
  const value = result.current;
  unmount();
  return value;
}

/** Entra con token che scadono tra expiresInMs (all'apertura il profilo arriva subito). */
async function signedInStore(expiresInMs: number) {
  const store = await loadStore();
  const tokens = storedTokens(expiresInMs);
  saveTokens(tokens);
  if (expiresInMs >= DAY) {
    fakeServer({ me: [ok({ profile: PROFILE })] });
    await store.restoreSiteSession();
  } else {
    // Sotto il giorno l'apertura rinnoverebbe: si entra con token lontani e poi si avvicina la scadenza.
    saveTokens({ ...tokens, expiresAt: NOW + 2 * DAY });
    fakeServer({ me: [ok({ profile: PROFILE })] });
    await store.restoreSiteSession();
    saveTokens(tokens);
  }
  expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  return store;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  unexpectedRequests = [];
  // Ogni richiesta non riuscita scrive un avviso: qui sono attese.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  expect(unexpectedRequests, 'richieste inattese').toEqual([]);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('apertura del sito (restoreSiteSession)', () => {
  it('senza token salvati non chiama il server ed è uscito', async () => {
    const store = await loadStore();
    const server = fakeServer({});
    expect(currentState(store)).toEqual({ status: 'checking' });
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(server.requests).toEqual([]);
  });

  it('sulla pagina di ritorno da Discord non fa nulla: lo stato resta «checking»', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    window.history.replaceState(null, '', `${SITE_DISCORD_CALLBACK_PATH}?code=abc&state=xyz`);
    const server = fakeServer({});
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'checking' });
    expect(server.requests).toEqual([]);
  });

  it('token salvati illeggibili: uscito, senza richieste; la voce rotta resta nel browser', async () => {
    const store = await loadStore();
    localStorage.setItem(TOKENS_KEY, '{non è json');
    const server = fakeServer({});
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(server.requests).toEqual([]);
    expect(localStorage.getItem(TOKENS_KEY)).toBe('{non è json');
  });

  it('token che scadono tra più di un giorno: rilegge il profilo con il token di accesso, i token restano gli stessi', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(DAY));
    const server = fakeServer({ me: [ok({ profile: PROFILE })] });
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(server.requests).toEqual([{ endpoint: 'me', method: 'GET', authorization: 'Bearer old-access', body: null }]);
    expect(readTokens()).toEqual(storedTokens(DAY));
  });

  it('token che scadono tra meno di un giorno: li rinnova (senza rileggere il profilo) e salva i nuovi', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(DAY - 1));
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    await store.restoreSiteSession();
    expect(server.requests).toEqual([{ endpoint: 'refresh', method: 'POST', authorization: null, body: { refreshToken: 'old-refresh' } }]);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
    expect(readTokens()).toEqual({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: renewedSession.expiresAt });
  });

  it('token di accesso rifiutato (invalid-grant): rinnova e, se il rinnovo riesce, entra con i nuovi token', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(401, 'invalid-grant')], refresh: [ok(renewedSession)] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['me', 'refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
    expect(readTokens()).toMatchObject({ accessToken: 'new-access' });
  });

  it.each(['invalid-grant', 'invalid-request'])('rinnovo rifiutato con %s: cancella i token ed è uscito senza messaggio', async (code) => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(401, 'invalid-grant')], refresh: [serverError(400, code)] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['me', 'refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('non più nel server Discord (dal profilo): cancella i token, lo dice e non riprova', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(403, 'not-guild-member')] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'not-guild-member' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('non più nel server Discord (dal rinnovo): cancella i token e lo dice', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    fakeServer({ refresh: [serverError(403, 'not-guild-member')] });
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'not-guild-member' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('profilo non disponibile per un momento: riprova dopo 1,5 s e poi entra', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(503, 'discord-unavailable'), ok({ profile: PROFILE })] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(1499);
    expect(server.endpoints()).toEqual(['me']);
    await vi.advanceTimersByTimeAsync(1);
    await restoring;
    expect(server.endpoints()).toEqual(['me', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  });

  it('profilo mai disponibile: tre tentativi (subito, dopo 1,5 s, dopo altri 4 s), poi uscito con l\'errore e i token restano', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(503, 'discord-unavailable')] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(1500);
    expect(server.endpoints()).toEqual(['me', 'me']);
    await vi.advanceTimersByTimeAsync(3999);
    expect(server.endpoints()).toEqual(['me', 'me']);
    await vi.advanceTimersByTimeAsync(1);
    await restoring;
    expect(server.endpoints()).toEqual(['me', 'me', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(7 * DAY));
  });

  it.each([
    ['richiesta che non arriva al server', NETWORK_FAILURE, 'discord-unavailable'],
    ['server non aggiornato (404)', { status: 404 }, 'server-outdated'],
    ['server non aggiornato (405)', { status: 405 }, 'server-outdated'],
    ['risposta inattesa (500 senza codice)', { status: 500 }, 'unexpected'],
    ['codice sconosciuto', serverError(400, 'boh'), 'unexpected'],
    // Anche invalid-request riprova: solo invalid-grant e not-guild-member interrompono i tentativi.
    ['invalid-request', serverError(400, 'invalid-request'), 'invalid-request'],
  ] as const)('profilo: %s → tre tentativi, poi errore %s e token conservati', async (_case, reply, errorCode) => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [reply] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(5500);
    await restoring;
    expect(server.endpoints()).toEqual(['me', 'me', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode });
    expect(readTokens()).toEqual(storedTokens(7 * DAY));
  });

  it('rinnovo non disponibile all\'apertura con il token ancora valido: rilegge il profilo ed entra, token conservati', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')], me: [ok({ profile: PROFILE })] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(10_000);
    await restoring;
    expect(server.requests.map(({ endpoint, authorization }) => [endpoint, authorization])).toEqual([
      ['refresh', null],
      ['me', 'Bearer old-access'],
    ]);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(MINUTE));
  });

  it('rinnovo non disponibile all\'apertura con il token già scaduto: nessun nuovo tentativo, uscito con l\'errore, token conservati', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(-MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(10_000);
    await restoring;
    expect(server.endpoints()).toEqual(['refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
  });

  it('rinnovo non disponibile all\'apertura, token valido ma non più nel server Discord: token cancellati e messaggio', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')], me: [serverError(403, 'not-guild-member')] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['refresh', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'not-guild-member' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('rinnovo non disponibile all\'apertura, token valido ma profilo rifiutato: uscito con l\'errore del rinnovo, un solo rinnovo', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')], me: [serverError(401, 'invalid-grant')] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['refresh', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(MINUTE));
  });

  it('rinnovo non disponibile all\'apertura, token valido e profilo mai disponibile: uscito con l\'errore del rinnovo, token conservati', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')], me: [{ status: 500 }] });
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(5500);
    await restoring;
    expect(server.endpoints()).toEqual(['refresh', 'me', 'me', 'me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(MINUTE));
  });

  it('profilo rifiutato e rinnovo non disponibile (token lontano dalla scadenza): uscito con l\'errore del rinnovo, profilo non riletto', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({ me: [serverError(401, 'invalid-grant')], refresh: [serverError(503, 'discord-unavailable')] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['me', 'refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(7 * DAY));
  });
});

describe('inizio dell\'accesso (signInWithDiscord)', () => {
  // jsdom non naviga verso Discord e lo segnala con console.error: qui è atteso.
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('salva il tentativo nella scheda e manda a Discord con PKCE, state e la pagina attuale come ritorno', async () => {
    const store = await loadStore();
    window.history.replaceState(null, '', '/proteste/7?tab=video');
    // jsdom non permette di intercettare location.assign: i parametri si leggono quando l'indirizzo viene composto.
    const toStringSpy = vi.spyOn(URLSearchParams.prototype, 'toString');
    await store.signInWithDiscord();
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as { state: string; codeVerifier: string; returnTo: string };
    expect(pending.returnTo).toBe('/proteste/7?tab=video');
    expect(pending.state).toMatch(/^[\w-]{43}$/);
    expect(pending.codeVerifier).toMatch(/^[\w-]{64}$/);
    const parameters = Object.fromEntries(toStringSpy.mock.contexts.at(-1) as URLSearchParams);
    expect(parameters).toEqual({
      client_id: SITE_DISCORD_APPLICATION_ID,
      response_type: 'code',
      redirect_uri: `${window.location.origin}${SITE_DISCORD_CALLBACK_PATH}`,
      scope: 'identify guilds.members.read',
      state: pending.state,
      code_challenge: await deriveCodeChallenge(pending.codeVerifier),
      code_challenge_method: 'S256',
      prompt: 'none',
    });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('pagina di ritorno indicata esplicitamente; ogni tentativo ha state e verifier nuovi', async () => {
    const store = await loadStore();
    await store.signInWithDiscord('/');
    const first = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as { state: string; codeVerifier: string; returnTo: string };
    await store.signInWithDiscord('/ticket');
    const second = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as { state: string; codeVerifier: string; returnTo: string };
    expect(first.returnTo).toBe('/');
    expect(second.returnTo).toBe('/ticket');
    expect(second.state).not.toBe(first.state);
    expect(second.codeVerifier).not.toBe(first.codeVerifier);
  });
});

describe('ritorno da Discord (completeSignIn)', () => {
  const pendingSignIn = (returnTo = '/proteste/7') => sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 'expected-state', codeVerifier: 'the-verifier', returnTo }));
  const callbackParams = (parameters: Record<string, string>) => new URLSearchParams(parameters);
  const sessionReply = ok({ ...renewedSession, profile: PROFILE });

  it('codice e state giusti: scambia il codice, salva i token, entra e torna alla pagina di partenza', async () => {
    const store = await loadStore();
    pendingSignIn('/proteste/7?tab=video');
    const server = fakeServer({ session: [sessionReply] });
    const result = await store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: true, returnTo: '/proteste/7?tab=video' });
    expect(server.requests).toEqual([
      {
        endpoint: 'session',
        method: 'POST',
        authorization: null,
        body: { code: 'the-code', codeVerifier: 'the-verifier', redirectUri: `${window.location.origin}${SITE_DISCORD_CALLBACK_PATH}` },
      },
    ]);
    expect(readTokens()).toEqual({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: renewedSession.expiresAt });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it.each([
    ['indirizzo esterno', 'https://evil.example/rubare', '/'],
    ['indirizzo senza protocollo («//»)', '//evil.example/rubare', '/'],
    ['percorso relativo', 'proteste', '/'],
    ['vuoto', '', '/'],
    ['percorso interno con query', '/gare/3?giro=2', '/gare/3?giro=2'],
    ['percorso con barra rovesciata («/\\»)', '/\\evil.example', '/'],
    ['percorso interno con query (protesta)', '/proteste/7?tab=video', '/proteste/7?tab=video'],
    ['percorso interno con query e «#»', '/gare/3?giro=2#giro-5', '/gare/3?giro=2#giro-5'],
    ['percorso interno con «..» (normalizzato)', '/gare/../ticket', '/ticket'],
    ['barra rovesciata codificata («%5C») nel percorso', '/gare/%5Cesterno.example', '/gare/%5Cesterno.example'],
    ['indirizzo senza protocollo verso altro dominio', '//esterno.example/x', '/'],
    ['due barre rovesciate', '\\\\esterno.example', '/'],
    ['barra rovesciata in mezzo al percorso', '/gare\\esterno.example', '/'],
    ['indirizzo https esterno', 'https://esterno.example/x', '/'],
    ['indirizzo http esterno', 'http://esterno.example/x', '/'],
    ['schema javascript', 'javascript:alert(1)', '/'],
    ['percorso con tabulazione', '/\t/esterno.example', '/'],
    ['percorso con a capo', '/\n/esterno.example', '/'],
    ['percorso con ritorno a capo', '/\r/esterno.example', '/'],
    ['percorso con U+0000', '/gare\u0000/3', '/'],
    ['percorso con U+007F', '/gare\u007F/3', '/'],
    ['percorso normalizzato che comincia con due barre («.»)', '/.//esterno.example', '/'],
    ['percorso normalizzato che comincia con due barre («..»)', '/gare/..//esterno.example', '/'],
    ['percorso normalizzato che comincia con due barre («%2e»)', '/%2e//esterno.example', '/'],
  ])('pagina di ritorno: %s (%j)', async (_case, returnTo, expected) => {
    const store = await loadStore();
    pendingSignIn(returnTo);
    fakeServer({ session: [sessionReply] });
    const result = await store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: true, returnTo: expected });
  });

  it('tentativo salvato senza pagina di ritorno: l\'accesso riesce e si torna a «/»', async () => {
    const store = await loadStore();
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 'expected-state', codeVerifier: 'the-verifier' }));
    fakeServer({ session: [sessionReply] });
    const result = await store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: true, returnTo: '/' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  });

  it('pagina di ritorno rifiutata: l\'accesso resta riuscito (token salvati, entrato), cambia solo la pagina', async () => {
    const store = await loadStore();
    pendingSignIn('//esterno.example/x');
    fakeServer({ session: [sessionReply] });
    const result = await store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: true, returnTo: '/' });
    expect(readTokens()).toEqual({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: renewedSession.expiresAt });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('accesso negato su Discord (access_denied): nessuna richiesta, uscito, tentativo cancellato', async () => {
    const store = await loadStore();
    pendingSignIn();
    const server = fakeServer({});
    const result = await store.completeSignIn(callbackParams({ error: 'access_denied', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: false, errorCode: 'access-denied' });
    expect(server.requests).toEqual([]);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it.each([
    ['state diverso', true, { code: 'the-code', state: 'other-state' }],
    ['state mancante', true, { code: 'the-code' }],
    ['codice mancante', true, { state: 'expected-state' }],
    ['nessun tentativo in corso nella scheda', false, { code: 'the-code', state: 'expected-state' }],
    // Un errore di Discord diverso da access_denied finisce qui (manca il codice).
    ['altro errore di Discord', true, { error: 'interaction_required', state: 'expected-state' }],
  ])('%s: invalid-request, nessuna richiesta, uscito, tentativo cancellato', async (_case, hasPending, parameters) => {
    const store = await loadStore();
    if (hasPending) pendingSignIn();
    const server = fakeServer({});
    const result = await store.completeSignIn(callbackParams(parameters));
    expect(result).toEqual({ isSuccess: false, errorCode: 'invalid-request' });
    expect(server.requests).toEqual([]);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it.each(['not-guild-member', 'invalid-grant', 'discord-unavailable'])('il server rifiuta lo scambio (%s): uscito con quell\'errore, nessun token salvato', async (code) => {
    const store = await loadStore();
    pendingSignIn();
    fakeServer({ session: [serverError(400, code)] });
    const result = await store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    expect(result).toEqual({ isSuccess: false, errorCode: code });
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: code });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('una sola volta per pagina: una seconda chiamata, anche con altri parametri, dà lo stesso esito senza nuove richieste', async () => {
    const store = await loadStore();
    pendingSignIn();
    const server = fakeServer({ session: [sessionReply] });
    const first = store.completeSignIn(callbackParams({ code: 'the-code', state: 'expected-state' }));
    const second = store.completeSignIn(callbackParams({ error: 'access_denied' }));
    expect(second).toBe(first);
    expect(await second).toEqual({ isSuccess: true, returnTo: '/proteste/7' });
    expect(server.endpoints()).toEqual(['session']);
  });
});

describe('uscita (signOutOfSite)', () => {
  it('cancella i token prima di revocarli sul server con il token di rinnovo', async () => {
    const store = await signedInStore(7 * DAY);
    let tokensDuringRevoke: string | null = 'non letto';
    const server = fakeServer({ 'sign-out': [{ status: 204 }] }, () => {
      tokensDuringRevoke = localStorage.getItem(TOKENS_KEY);
    });
    await store.signOutOfSite();
    expect(tokensDuringRevoke).toBeNull();
    expect(server.requests).toEqual([{ endpoint: 'sign-out', method: 'POST', authorization: null, body: { refreshToken: 'old-refresh' } }]);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('revoca non riuscita: resta uscito, nessun errore', async () => {
    const store = await signedInStore(7 * DAY);
    fakeServer({ 'sign-out': [NETWORK_FAILURE] });
    await expect(store.signOutOfSite()).resolves.toBeUndefined();
    expect(currentState(store)).toEqual({ status: 'signed-out' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
  });

  it('senza token salvati: uscito, nessuna richiesta', async () => {
    const store = await loadStore();
    const server = fakeServer({});
    await store.signOutOfSite();
    expect(server.requests).toEqual([]);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
  });
});

describe('token per le richieste (getFreshSiteAccessToken)', () => {
  it('chi non è entrato riceve null, anche con token salvati, e non si chiama il server', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({});
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(server.requests).toEqual([]);
  });

  it('token che scade tra più di 5 minuti: quello salvato, senza richieste', async () => {
    const store = await signedInStore(7 * DAY);
    saveTokens(storedTokens(5 * MINUTE + 1));
    const server = fakeServer({});
    expect(await store.getFreshSiteAccessToken()).toBe('old-access');
    expect(server.requests).toEqual([]);
  });

  it.each([
    ['esattamente 5 minuti', 5 * MINUTE],
    ['meno di 5 minuti', 5 * MINUTE - 1],
    ['già scaduto', -MINUTE],
  ])('token che scade tra %s: lo rinnova e restituisce il nuovo', async (_case, expiresInMs) => {
    const store = await signedInStore(expiresInMs);
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    expect(await store.getFreshSiteAccessToken()).toBe('new-access');
    expect(server.requests).toEqual([{ endpoint: 'refresh', method: 'POST', authorization: null, body: { refreshToken: 'old-refresh' } }]);
    expect(readTokens()).toMatchObject({ accessToken: 'new-access', refreshToken: 'new-refresh' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
  });

  it('rinnovo rifiutato (invalid-grant): null, token cancellati, uscito senza messaggio', async () => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [serverError(401, 'invalid-grant')] });
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(currentState(store)).toEqual({ status: 'signed-out' });
  });

  it('rinnovo non disponibile con il token ancora valido: il vecchio token, entrato, token invariati', async () => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    expect(await store.getFreshSiteAccessToken()).toBe('old-access');
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(MINUTE));
  });

  it('rinnovo non disponibile con il token già scaduto: null, ma resta entrato e i token restano', async () => {
    const store = await signedInStore(-MINUTE);
    fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
  });

  it('due richieste insieme con il token in scadenza: un solo rinnovo, entrambe ricevono il nuovo token', async () => {
    const store = await signedInStore(MINUTE);
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    const tokens = await Promise.all([store.getFreshSiteAccessToken(), store.getFreshSiteAccessToken()]);
    expect(tokens).toEqual(['new-access', 'new-access']);
    expect(server.requests.map((request) => request.body)).toEqual([{ refreshToken: 'old-refresh' }]);
  });

  it('archiviazione del browser non disponibile: entra, ma le richieste non hanno token (SOSPETTO)', async () => {
    const store = await loadStore();
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 'expected-state', codeVerifier: 'the-verifier', returnTo: '/' }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota superata', 'QuotaExceededError');
    });
    const server = fakeServer({ session: [ok({ ...renewedSession, profile: PROFILE })] });
    await store.completeSignIn(new URLSearchParams({ code: 'the-code', state: 'expected-state' }));
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(server.endpoints()).toEqual(['session']);
  });
});

describe('sessione scaduta e notifiche dello stato', () => {
  it('endExpiredSiteSession: cancella i token ed è uscito con invalid-grant', async () => {
    const store = await signedInStore(7 * DAY);
    store.endExpiredSiteSession();
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'invalid-grant' });
  });

  it('useSiteAuth si aggiorna a ogni cambio di stato', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    fakeServer({ me: [ok({ profile: PROFILE })] });
    const { result } = renderHook(() => store.useSiteAuth());
    expect(result.current).toEqual({ status: 'checking' });
    await act(() => store.restoreSiteSession());
    expect(result.current).toEqual({ status: 'signed-in', profile: PROFILE });
    act(() => store.endExpiredSiteSession());
    expect(result.current).toEqual({ status: 'signed-out', errorCode: 'invalid-grant' });
  });
});

const LOCK_NAME = 'race-control-site-discord-refresh';

/**
 * navigator.locks finto (jsdom non ha la Web Locks API): concede un blocco per nome alla volta, in ordine.
 * beforeGrant gira ogni volta che il blocco viene concesso, prima della funzione: simula un'altra scheda che ha
 * appena finito il suo turno. Con failRequest la richiesta del blocco rifiuta senza eseguire la funzione.
 */
function installFakeLocks(options: { readonly beforeGrant?: () => void; readonly failRequest?: boolean } = {}) {
  const waiting: (() => void)[] = [];
  const names: string[] = [];
  const tokensAtRelease: unknown[] = [];
  let isHeld = false;
  const request = vi.fn((name: string, callback: () => unknown) => {
    names.push(name);
    if (options.failRequest) return Promise.reject(new DOMException('Blocco non disponibile', 'SecurityError'));
    return new Promise((resolve, reject) => {
      const grant = () => {
        isHeld = true;
        options.beforeGrant?.();
        void Promise.resolve()
          .then(callback)
          .then(resolve, reject)
          .finally(() => {
            tokensAtRelease.push(readTokens());
            isHeld = false;
            waiting.shift()?.();
          });
      };
      if (isHeld) waiting.push(grant);
      else grant();
    });
  });
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
  return { request, names, tokensAtRelease, isHeld: () => isHeld };
}

const tokensFromOtherTab = { accessToken: 'other-access', refreshToken: 'other-refresh', expiresAt: NOW + 7 * DAY };

describe('un solo rinnovo alla volta', () => {
  it('tre richieste insieme nella stessa scheda: un solo rinnovo, stesso token per tutte', async () => {
    const store = await signedInStore(MINUTE);
    const locks = installFakeLocks();
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    const tokens = await Promise.all([store.getFreshSiteAccessToken(), store.getFreshSiteAccessToken(), store.getFreshSiteAccessToken()]);
    expect(tokens).toEqual(['new-access', 'new-access', 'new-access']);
    expect(server.endpoints()).toEqual(['refresh']);
    expect(locks.names).toEqual([LOCK_NAME]);
  });

  it('apertura e richiesta contemporanee: un solo rinnovo', async () => {
    const store = await signedInStore(MINUTE);
    installFakeLocks();
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    const [, token] = await Promise.all([store.restoreSiteSession(), store.getFreshSiteAccessToken()]);
    expect(token).toBe('new-access');
    expect(server.endpoints()).toEqual(['refresh']);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
  });

  it('il rinnovo parte con il blocco tenuto e i nuovi token sono salvati prima di lasciarlo', async () => {
    const store = await signedInStore(MINUTE);
    const locks = installFakeLocks();
    let wasHeldDuringRequest = false;
    fakeServer({ refresh: [ok(renewedSession)] }, () => {
      wasHeldDuringRequest = locks.isHeld();
    });
    expect(await store.getFreshSiteAccessToken()).toBe('new-access');
    expect(wasHeldDuringRequest).toBe(true);
    expect(locks.tokensAtRelease).toEqual([{ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: renewedSession.expiresAt }]);
  });

  it('un\'altra scheda ha già rinnovato mentre si aspettava il blocco: nessun rinnovo, si usano i suoi token', async () => {
    const store = await signedInStore(MINUTE);
    installFakeLocks({ beforeGrant: () => saveTokens(tokensFromOtherTab) });
    const server = fakeServer({});
    expect(await store.getFreshSiteAccessToken()).toBe('other-access');
    expect(server.requests).toEqual([]);
    expect(readTokens()).toEqual(tokensFromOtherTab);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  });

  it('all\'apertura, un\'altra scheda ha già rinnovato: nessun rinnovo, profilo riletto con il suo token di accesso', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    installFakeLocks({ beforeGrant: () => saveTokens(tokensFromOtherTab) });
    const server = fakeServer({ me: [ok({ profile: RENEWED_PROFILE })] });
    await store.restoreSiteSession();
    expect(server.requests).toEqual([{ endpoint: 'me', method: 'GET', authorization: 'Bearer other-access', body: null }]);
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
    expect(readTokens()).toEqual(tokensFromOtherTab);
  });

  it('all\'apertura, un\'altra scheda ha già rinnovato ma il suo token è rifiutato: uscito con l\'errore, token conservati, nessun rinnovo', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    installFakeLocks({ beforeGrant: () => saveTokens(tokensFromOtherTab) });
    const server = fakeServer({ me: [serverError(401, 'invalid-grant')] });
    await store.restoreSiteSession();
    expect(server.endpoints()).toEqual(['me']);
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'invalid-grant' });
    expect(readTokens()).toEqual(tokensFromOtherTab);
  });

  it('un\'altra scheda è uscita mentre si aspettava il blocco: nessun rinnovo, null e uscito senza messaggio', async () => {
    const store = await signedInStore(MINUTE);
    installFakeLocks({ beforeGrant: () => localStorage.removeItem(TOKENS_KEY) });
    const server = fakeServer({});
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(server.requests).toEqual([]);
    expect(currentState(store)).toEqual({ status: 'signed-out' });
  });

  it('richiesta del blocco rifiutata: si rinnova lo stesso, una volta sola', async () => {
    const store = await signedInStore(MINUTE);
    installFakeLocks({ failRequest: true });
    const server = fakeServer({ refresh: [ok(renewedSession)] });
    const tokens = await Promise.all([store.getFreshSiteAccessToken(), store.getFreshSiteAccessToken()]);
    expect(tokens).toEqual(['new-access', 'new-access']);
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('finito un rinnovo, un token di nuovo in scadenza ne avvia uno nuovo', async () => {
    const store = await signedInStore(MINUTE);
    installFakeLocks();
    const server = fakeServer({ refresh: [ok(renewedSession), ok({ ...renewedSession, accessToken: 'newer-access', refreshToken: 'newer-refresh' })] });
    expect(await store.getFreshSiteAccessToken()).toBe('new-access');
    saveTokens({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: NOW + MINUTE });
    expect(await store.getFreshSiteAccessToken()).toBe('newer-access');
    expect(server.requests.map((request) => request.body)).toEqual([{ refreshToken: 'old-refresh' }, { refreshToken: 'new-refresh' }]);
  });

  it('rinnovo senza risposta: a 15 s si interrompe, il blocco si libera per le altre schede e i token restano', async () => {
    const store = await signedInStore(-MINUTE);
    const locks = installFakeLocks();
    const server = fakeServer({ refresh: [HANGING] });
    const tokenRequest = store.getFreshSiteAccessToken();
    let hasOtherTabRun = false;
    const otherTab = navigator.locks.request(LOCK_NAME, () => {
      hasOtherTabRun = true;
    });
    await vi.advanceTimersByTimeAsync(14_999);
    expect(server.endpoints()).toEqual(['refresh']);
    expect(server.signals[0]?.aborted).toBe(false);
    expect(locks.isHeld()).toBe(true);
    expect(hasOtherTabRun).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await tokenRequest).toBeNull();
    await otherTab;
    expect(server.signals[0]?.aborted).toBe(true);
    expect(hasOtherTabRun).toBe(true);
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
    // Esito passeggero: si resta entrati.
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  });

  it('rinnovo senza risposta e senza Web Locks: a 15 s si interrompe e i token restano', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({ refresh: [HANGING] });
    const tokenRequest = store.getFreshSiteAccessToken();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(server.signals[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await tokenRequest).toBeNull();
    expect(server.signals[0]?.aborted).toBe(true);
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
    // Esito passeggero: si resta entrati.
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
  });
});

describe('token per le richieste con l\'esito (getSiteAccessToken)', () => {
  it('chi non è entrato: signed-out, senza richieste', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(7 * DAY));
    const server = fakeServer({});
    expect(await store.getSiteAccessToken()).toEqual({ status: 'signed-out' });
    expect(server.requests).toEqual([]);
  });

  it('entrato ma token non più salvati: signed-out, senza richieste', async () => {
    const store = await signedInStore(7 * DAY);
    localStorage.removeItem(TOKENS_KEY);
    const server = fakeServer({});
    expect(await store.getSiteAccessToken()).toEqual({ status: 'signed-out' });
    expect(server.requests).toEqual([]);
  });

  it('token lontano dalla scadenza: ready con quello salvato, senza richieste', async () => {
    const store = await signedInStore(7 * DAY);
    const server = fakeServer({});
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(server.requests).toEqual([]);
  });

  it('rinnovo riuscito: ready con il nuovo token', async () => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [ok(renewedSession)] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'new-access' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: RENEWED_PROFILE });
  });

  it.each(['invalid-grant', 'invalid-request'])('rinnovo rifiutato con %s: signed-out, token cancellati, uscito senza messaggio', async (code) => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [serverError(400, code)] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'signed-out' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(currentState(store)).toEqual({ status: 'signed-out' });
  });

  it('rinnovo con not-guild-member: signed-out, token cancellati e messaggio', async () => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [serverError(403, 'not-guild-member')] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'signed-out' });
    expect(localStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'not-guild-member' });
  });

  it.each([
    ['discord-unavailable', serverError(503, 'discord-unavailable')],
    ['rete assente', NETWORK_FAILURE],
    ['too-many-requests', serverError(429, 'too-many-requests')],
    ['server non aggiornato', { status: 404 }],
    ['risposta inattesa', { status: 500 }],
  ] as const)('rinnovo passeggero (%s) con il token ancora valido: ready con il vecchio, entrato, token invariati', async (_case, reply) => {
    const store = await signedInStore(MINUTE);
    fakeServer({ refresh: [reply] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(MINUTE));
  });

  it.each([
    ['discord-unavailable', 'unavailable', serverError(503, 'discord-unavailable')],
    ['rete assente', 'unavailable', NETWORK_FAILURE],
    ['server non aggiornato', 'unavailable', { status: 404 }],
    ['risposta inattesa', 'unavailable', { status: 500 }],
    ['too-many-requests', 'too-many-requests', serverError(429, 'too-many-requests')],
  ] as const)('rinnovo passeggero (%s) con il token già scaduto: unavailable con problema %s, entrato, token invariati', async (_case, problem, reply) => {
    const store = await signedInStore(-MINUTE);
    fakeServer({ refresh: [reply] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
  });

  it('token che scade tra un millesimo di secondo: ancora valido, quindi ready con il vecchio', async () => {
    const store = await signedInStore(1);
    fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
  });

  it('uscito mentre si aspettava il rinnovo: signed-out, anche se il vecchio token sarebbe ancora valido', async () => {
    const store = await signedInStore(2 * MINUTE);
    fakeServer({ refresh: [HANGING] });
    const tokenRequest = store.getSiteAccessToken();
    store.endExpiredSiteSession();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await tokenRequest).toEqual({ status: 'signed-out' });
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'invalid-grant' });
  });

  it('durante la pausa un\'altra scheda ha salvato token nuovi: ready con quelli, senza richieste', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    await store.getSiteAccessToken();
    saveTokens(tokensFromOtherTab);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'other-access' });
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('token che scade proprio adesso: è già scaduto, quindi unavailable', async () => {
    const store = await signedInStore(0);
    fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'unavailable' });
  });
});

describe('rinnovo senza risposta (tempo massimo)', () => {
  it('token ancora valido: a 15 s ready con il vecchio token, entrato, e parte la pausa', async () => {
    const store = await signedInStore(2 * MINUTE);
    const server = fakeServer({ refresh: [HANGING] });
    const tokenRequest = store.getSiteAccessToken();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await tokenRequest).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(readTokens()).toEqual(storedTokens(2 * MINUTE));
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('token già scaduto: a 15 s unavailable, entrato, e parte la pausa', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({ refresh: [HANGING] });
    const tokenRequest = store.getSiteAccessToken();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await tokenRequest).toEqual({ status: 'unavailable', problem: 'unavailable' });
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'unavailable' });
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('all\'apertura, tempo scaduto mentre si legge la risposta: esito come discord-unavailable', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(-MINUTE));
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit = {}) => {
        const body = new ReadableStream({
          start(controller) {
            init.signal?.addEventListener('abort', () => controller.error(new DOMException('Richiesta interrotta', 'AbortError')));
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      }),
    );
    const restoring = store.restoreSiteSession();
    await vi.advanceTimersByTimeAsync(15_000);
    await restoring;
    expect(currentState(store)).toEqual({ status: 'signed-out', errorCode: 'discord-unavailable' });
    expect(readTokens()).toEqual(storedTokens(-MINUTE));
  });
});

describe('pausa dopo un rinnovo passeggero', () => {
  it('per 60 s nessun nuovo rinnovo; a 60 s la richiesta successiva riprova', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable'), ok(renewedSession)] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'unavailable' });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'unavailable' });
    expect(await store.getFreshSiteAccessToken()).toBeNull();
    expect(server.endpoints()).toEqual(['refresh']);
    await vi.advanceTimersByTimeAsync(1);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'new-access' });
    expect(server.endpoints()).toEqual(['refresh', 'refresh']);
  });

  it('durante la pausa il problema resta quello del rinnovo non riuscito (too-many-requests)', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({ refresh: [serverError(429, 'too-many-requests')] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'too-many-requests' });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'unavailable', problem: 'too-many-requests' });
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('durante la pausa, con il token ancora valido: ready con il vecchio token, senza richieste', async () => {
    const store = await signedInStore(2 * MINUTE);
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')] });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(server.endpoints()).toEqual(['refresh']);
  });

  it('dopo la pausa un rinnovo riuscito, e poi un nuovo token in scadenza si rinnova subito', async () => {
    const store = await signedInStore(-MINUTE);
    const server = fakeServer({
      refresh: [serverError(503, 'discord-unavailable'), ok(renewedSession), ok({ ...renewedSession, accessToken: 'newer-access', refreshToken: 'newer-refresh' })],
    });
    await store.getSiteAccessToken();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'new-access' });
    saveTokens({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: Date.now() + MINUTE });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'newer-access' });
    expect(server.endpoints()).toEqual(['refresh', 'refresh', 'refresh']);
  });

  it('rinnovo passeggero all\'apertura: la pausa vale anche per le richieste successive', async () => {
    const store = await loadStore();
    saveTokens(storedTokens(MINUTE));
    const server = fakeServer({ refresh: [serverError(503, 'discord-unavailable')], me: [ok({ profile: PROFILE })] });
    await store.restoreSiteSession();
    expect(currentState(store)).toEqual({ status: 'signed-in', profile: PROFILE });
    expect(await store.getSiteAccessToken()).toEqual({ status: 'ready', accessToken: 'old-access' });
    expect(server.endpoints()).toEqual(['refresh', 'me']);
  });
});
