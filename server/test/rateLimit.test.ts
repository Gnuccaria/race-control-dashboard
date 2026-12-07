import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { MembershipChecker } from '../src/auth/authorizeRequest';
import type { Env } from '../src/env';
import { rateLimitGroupOf, type RateLimitGroup } from '../src/http/rateLimit';
import { createCountingLimiter, createExceededLimiter, createFailingLimiter } from './support/fakeRateLimiter';
import { type HttpMethod, PROTECTED_ROUTES, PUBLIC_ROUTES, routeKey } from './support/routeCatalog';
import { createSeededEnv } from './support/seededEnv';
import { createTestEnv, MEMBERSHIPS, readError } from './support/testApp';

/** Gruppo di limite atteso per le rotte pubbliche (criterio 1 della spec); tutte le rotte protette sono «rotte con token». */
const PUBLIC_ROUTE_GROUPS: Record<string, RateLimitGroup> = {
  'GET /health': 'none',
  'GET /public/races': 'none',
  'GET /public/races/1': 'none',
  'GET /public/disconnection-tickets/availability': 'none',
  'GET /public/races/1/report.pdf': 'race-report',
  'POST /public/discord/session': 'site-sign-in',
  'POST /public/discord/refresh': 'site-sign-in',
  'POST /public/discord/sign-out': 'site-sign-in',
};

const ALL_ROUTES = [
  ...PROTECTED_ROUTES.map((route) => ({ ...route, group: 'token-routes' as RateLimitGroup })),
  ...PUBLIC_ROUTES.map((route) => ({ ...route, group: PUBLIC_ROUTE_GROUPS[routeKey(route)] })),
];

const CLIENT_IP = '203.0.113.7';

function buildRequest(method: HttpMethod, path: string, headers: Record<string, string> = {}) {
  return new Request(`https://race-control-api.test${path}`, {
    method,
    headers: { Authorization: 'Bearer token-director', 'CF-Connecting-IP': CLIENT_IP, ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(method === 'GET' ? {} : { body: '{}' }),
  });
}

/** App con verifica e Discord che contano le chiamate: una richiesta fermata dal limite non deve arrivarci. */
function countingApp() {
  const calls = { membership: 0, discord: 0 };
  const checkMembership: MembershipChecker = (accessToken) => {
    calls.membership += 1;
    return Promise.resolve(MEMBERSHIPS[accessToken] ?? { status: 'invalid-token' });
  };
  const discordFetch = (() => {
    calls.discord += 1;
    return Promise.resolve(new Response('{}', { status: 200 }));
  }) as typeof fetch;
  return { calls, handleRequest: createApp(checkMembership, discordFetch) };
}

const withLimiters = (env: Env, limiters: Partial<Env>): Env => ({ ...env, ...limiters });

describe('gruppi dei limiti di frequenza', () => {
  it('ogni rotta del catalogo ha il suo gruppo', () => {
    for (const route of ALL_ROUTES) {
      expect(route.group, routeKey(route)).toBeDefined();
      expect(rateLimitGroupOf(route.method, route.path), routeKey(route)).toBe(route.group);
    }
  });

  it('una rotta che non è in nessun elenco vale «rotte con token»', () => {
    expect(rateLimitGroupOf('GET', '/percorso-inventato')).toBe('token-routes');
    expect(rateLimitGroupOf('GET', '/public/qualcosa-di-nuovo')).toBe('token-routes');
    expect(rateLimitGroupOf('GET', '/public/races/1/report.pdf/')).toBe('token-routes');
  });
});

describe('limite superato', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const exceededEnv = (env: Env) =>
    withLimiters(env, {
      RATE_LIMIT_TOKEN_ROUTES: createExceededLimiter(),
      RATE_LIMIT_SITE_SIGN_IN: createExceededLimiter(),
      RATE_LIMIT_RACE_REPORT: createExceededLimiter(),
      RATE_LIMIT_DISCORD_CHECKS: createExceededLimiter(),
    });

  it.each(ALL_ROUTES.filter((route) => route.group !== 'none' && route.group !== 'race-report').map((route) => [routeKey(route), route] as const))(
    '%s → 429 too-many-requests senza verificare il token',
    async (_key, route) => {
      const { calls, handleRequest } = countingApp();
      const response = await handleRequest(buildRequest(route.method, route.path), exceededEnv(await createSeededEnv()));
      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('60');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await readError(response)).toBe('too-many-requests');
      expect(calls).toEqual({ membership: 0, discord: 0 });
    },
  );

  it('referto → 429 con la pagina HTML, senza generare il PDF', async () => {
    const { calls, handleRequest } = countingApp();
    const response = await handleRequest(buildRequest('GET', '/public/races/1/report.pdf'), exceededEnv(await createSeededEnv()));
    expect(response.status).toBe(429);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(calls).toEqual({ membership: 0, discord: 0 });
  });

  it.each(ALL_ROUTES.filter((route) => route.group === 'none').map((route) => [routeKey(route), route] as const))('%s risponde come senza limiti', async (_key, route) => {
    const env = await createSeededEnv();
    const withoutLimits = await countingApp().handleRequest(buildRequest(route.method, route.path), env);
    const withLimits = await countingApp().handleRequest(buildRequest(route.method, route.path), exceededEnv(env));
    expect(withLimits.status).toBe(withoutLimits.status);
    expect(withLimits.status).toBe(200);
  });

  it('il 429 finisce nei log con il suo codice, senza IP né token', async () => {
    const warn = vi.mocked(console.warn);
    const { handleRequest } = countingApp();
    await handleRequest(buildRequest('GET', '/crews'), exceededEnv(createTestEnv()));
    const logged = warn.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logged).toContain('GET /crews → 429 too-many-requests');
    expect(logged).not.toContain(CLIENT_IP);
    expect(logged).not.toContain('token-director');
  });
});

describe('pagina 429 del referto', () => {
  const EXPECTED_TEXTS = {
    it: 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.',
    en: 'Too many requests from this network in a short time: wait a minute and try again.',
    fr: 'Trop de requêtes en peu de temps depuis ce réseau : attendez une minute et réessayez.',
    de: 'Zu viele Anfragen aus diesem Netzwerk in kurzer Zeit: Warte eine Minute und versuche es erneut.',
  } as const;

  const reportPage = async (query: string) => {
    const env = withLimiters(createTestEnv(), { RATE_LIMIT_RACE_REPORT: createExceededLimiter() });
    const response = await countingApp().handleRequest(buildRequest('GET', `/public/races/1/report.pdf${query}`), env);
    expect(response.status).toBe(429);
    return response.text();
  };

  it.each(Object.entries(EXPECTED_TEXTS))('?lang=%s', async (language, text) => {
    const html = await reportPage(`?lang=${language}`);
    expect(html).toContain(`<html lang="${language}">`);
    expect(html).toContain(text);
  });

  it.each(['', '?lang=', '?lang=xx', '?lang=<script>'])('italiano se la lingua manca o non è valida (%s)', async (query) => {
    const html = await reportPage(query);
    expect(html).toContain('<html lang="it">');
    expect(html).toContain(EXPECTED_TEXTS.it);
    expect(html).not.toContain('<script>');
  });
});

describe('conteggio per IP e per gruppo', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1200 richieste passano, la 1201ª riceve 429; un altro IP e un altro gruppo non sono toccati', async () => {
    const tokenRoutes = createCountingLimiter(1200);
    const raceReport = createCountingLimiter(20);
    const env = withLimiters(createTestEnv(), { RATE_LIMIT_TOKEN_ROUTES: tokenRoutes, RATE_LIMIT_RACE_REPORT: raceReport });
    const { handleRequest } = countingApp();
    const crewsFrom = (ip: string) => handleRequest(buildRequest('GET', '/crews', { Authorization: 'Bearer token-inventato', 'CF-Connecting-IP': ip }), env);

    for (let index = 0; index < 1200; index += 1) expect((await crewsFrom(CLIENT_IP)).status).toBe(401);
    const blocked = await crewsFrom(CLIENT_IP);
    expect(blocked.status).toBe(429);
    expect(await readError(blocked)).toBe('too-many-requests');

    expect((await crewsFrom('198.51.100.9')).status).toBe(401);
    // Stesso IP, gruppo del referto: gara inesistente → 404 come oggi, non 429.
    expect((await handleRequest(buildRequest('GET', '/public/races/999/report.pdf'), env)).status).toBe(404);
  });
});

describe('chiave del limite', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const SPOOFED_HEADERS: readonly Record<string, string>[] = [
    { 'X-Forwarded-For': '192.0.2.1' },
    { 'X-Forwarded-For': '192.0.2.2, 192.0.2.3, 10.0.0.1' },
    { 'X-Real-IP': '192.0.2.4' },
    { 'True-Client-IP': '192.0.2.5' },
    { Forwarded: 'for=192.0.2.6;proto=https' },
    { 'X-Forwarded-For': '192.0.2.7', 'X-Real-IP': '192.0.2.8', 'True-Client-IP': '192.0.2.9', Forwarded: 'for=192.0.2.10' },
  ];

  it('è solo CF-Connecting-IP: le intestazioni scritte dal client non la cambiano', async () => {
    const limiter = createCountingLimiter(1200);
    const env = withLimiters(createTestEnv(), { RATE_LIMIT_TOKEN_ROUTES: limiter });
    const { handleRequest } = countingApp();
    await handleRequest(buildRequest('GET', '/crews'), env);
    for (const headers of SPOOFED_HEADERS) await handleRequest(buildRequest('GET', '/crews', headers), env);
    expect(new Set(limiter.keys)).toEqual(new Set([limiter.keys[0]]));
    expect(limiter.keys[0]).toContain(CLIENT_IP);
    expect(limiter.countOf(limiter.keys[0] ?? '')).toBe(SPOOFED_HEADERS.length + 1);
  });

  it('in IPv6 si conta per rete /64, in IPv4 per indirizzo', async () => {
    const limiter = createCountingLimiter(1200);
    const env = withLimiters(createTestEnv(), { RATE_LIMIT_TOKEN_ROUTES: limiter });
    const { handleRequest } = countingApp();
    const keyFor = async (address: string) => {
      await handleRequest(buildRequest('GET', '/crews', { 'CF-Connecting-IP': address }), env);
      return limiter.keys.at(-1);
    };
    const sameNetwork = await Promise.all(['2001:db8:1:2::1', '2001:0DB8:0001:0002:ffff:eeee:dddd:cccc', '2001:db8:1:2:0:0:0:abcd'].map(keyFor));
    expect(new Set(sameNetwork).size).toBe(1);
    expect(await keyFor('2001:db8:1:3::1')).not.toBe(sameNetwork[0]);
    expect(await keyFor('198.51.100.1')).not.toBe(await keyFor('198.51.100.2'));
  });

  it('senza CF-Connecting-IP la chiave è quella comune, anche con le altre intestazioni', async () => {
    const limiter = createCountingLimiter(1200);
    const env = withLimiters(createTestEnv(), { RATE_LIMIT_TOKEN_ROUTES: limiter });
    const { handleRequest } = countingApp();
    const withoutClientIp = (headers: Record<string, string>) =>
      new Request('https://race-control-api.test/crews', { headers: { Authorization: 'Bearer token-director', ...headers } });
    await handleRequest(withoutClientIp({}), env);
    for (const headers of SPOOFED_HEADERS) await handleRequest(withoutClientIp(headers), env);
    expect(new Set(limiter.keys)).toEqual(new Set([limiter.keys[0]]));
    for (const headers of SPOOFED_HEADERS) for (const value of Object.values(headers)) expect(limiter.keys[0]).not.toContain(value);
  });
});

describe('limitatore assente o in errore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('senza binding non si applica nessun limite', async () => {
    const { calls, handleRequest } = countingApp();
    const response = await handleRequest(buildRequest('GET', '/crews'), createTestEnv());
    expect(response.status).toBe(200);
    expect(calls.membership).toBe(1);
  });

  it('se limit() dà errore la richiesta passa, con un avviso nei log senza IP né token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { calls, handleRequest } = countingApp();
    const response = await handleRequest(buildRequest('GET', '/crews'), withLimiters(createTestEnv(), { RATE_LIMIT_TOKEN_ROUTES: createFailingLimiter() }));
    expect(response.status).toBe(200);
    expect(calls.membership).toBe(1);
    expect(warn).toHaveBeenCalled();
    const logged = warn.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
    expect(logged).not.toContain(CLIENT_IP);
    expect(logged).not.toContain('token-director');
  });
});
