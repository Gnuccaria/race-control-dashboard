import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { clearMemberRolesForTests } from '../src/discord/guildMemberLookup';
import type { Env } from '../src/env';
import { clearSiteMembersForTests } from '../src/siteAuth/siteDiscordAuth';
import {
  appTextOf,
  candidatePathsIn,
  expandPathPattern,
  HTTP_METHODS,
  type HttpMethod,
  PROTECTED_ROUTES,
  PUBLIC_ROUTES,
  type RouteAccess,
  routeKey,
} from './support/routeCatalog';
import { createSeededEnv } from './support/seededEnv';
import { MEMBERSHIPS } from './support/testApp';

/**
 * Test di caratterizzazione: fotografano chi può chiamare ogni rotta OGGI. Non dicono se la scelta è giusta;
 * le scelte da rivedere sono nel backlog. Per cambiare un ruolo richiesto si cambia anche la tabella in
 * support/routeCatalog.ts: è voluto, così il cambio si vede nella revisione.
 */

const API = 'https://race-control-api.test';
const SITE_MEMBER_TOKEN = 'site-member';
const SITE_OUTSIDER_TOKEN = 'site-outsider';
const SCOPES = ['identify', 'guilds.members.read'];

/** Discord simulato per il sito: token del sito (membro o no) e token dell'app desktop, che il sito deve rifiutare. */
const fakeDiscord = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = String(input);
  const authorization = new Headers(init?.headers).get('Authorization');
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (url.endsWith('/oauth2/@me')) {
    if (authorization === `Bearer ${SITE_MEMBER_TOKEN}` || authorization === `Bearer ${SITE_OUTSIDER_TOKEN}`) return json({ application: { id: 'site-app-1' }, scopes: SCOPES });
    if (authorization === 'Bearer token-organization') return json({ application: { id: 'app-1' }, scopes: SCOPES });
    return json({}, 401);
  }
  if (url.endsWith('/users/@me/guilds/guild-1/member')) {
    if (authorization === `Bearer ${SITE_MEMBER_TOKEN}`) return json({ nick: null, roles: [], user: { id: '80351110224678912', username: 'pilota', global_name: 'Pilota', avatar: null } });
    if (authorization === `Bearer ${SITE_OUTSIDER_TOKEN}`) return json({}, 404);
    return json({}, 401);
  }
  // Nessun'altra chiamata deve uscire: risposta 404 senza nuovi tentativi.
  return json({}, 404);
}) as typeof fetch;

/** I siti di vetture e tracciati non si scaricano davvero. */
const fakeSourceFetch = (() => Promise.resolve(new Response('', { status: 404 }))) as unknown as Parameters<typeof createApp>[2];

const handleRequest = createApp((accessToken) => Promise.resolve(MEMBERSHIPS[accessToken] ?? { status: 'invalid-token' }), fakeDiscord, fakeSourceFetch);

function call(env: Env, method: HttpMethod, path: string, accessToken?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: API };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return handleRequest(new Request(`${API}${path}`, { method, headers, body: method === 'GET' ? undefined : '{}' }), env);
}

/** Codice d'errore della risposta, '' se non è un errore JSON (es. il PDF del referto). */
async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.clone().json().catch(() => null)) as { error?: { code?: string } } | null;
  return body?.error?.code ?? '';
}

/** Esito dal punto di vista dell'accesso: negato (con il codice) oppure ammesso (qualunque altra risposta). */
async function accessOutcome(response: Response): Promise<string> {
  const code = await errorCodeOf(response);
  const denials = ['not-signed-in', 'missing-role', 'invalid-grant', 'not-guild-member'];
  return denials.includes(code) ? `${response.status} ${code}` : 'ammesso';
}

const APP_TOKENS = { organization: 'token-organization', raceControl: 'token-race-control', stewards: 'token-steward' } as const;
const appRoleAllowed = (access: RouteAccess, role: keyof typeof APP_TOKENS) => access === 'any' || access === role;

let env: Env;

beforeAll(async () => {
  env = await createSeededEnv();
});

beforeEach(() => {
  clearSiteMembersForTests();
  clearMemberRolesForTests();
});

describe('matrice dei permessi: rotte dell\'app', () => {
  const appRoutes = PROTECTED_ROUTES.filter((route) => route.access !== 'site');

  it.each(appRoutes.map((route) => [routeKey(route), route] as const))('%s', async (_name, route) => {
    const outcomes = {
      senzaToken: await accessOutcome(await call(env, route.method, route.path)),
      tokenNonValido: await accessOutcome(await call(env, route.method, route.path, 'token-sconosciuto')),
      senzaRuolo: await accessOutcome(await call(env, route.method, route.path, 'token-no-role')),
      organization: await accessOutcome(await call(env, route.method, route.path, APP_TOKENS.organization)),
      raceControl: await accessOutcome(await call(env, route.method, route.path, APP_TOKENS.raceControl)),
      stewards: await accessOutcome(await call(env, route.method, route.path, APP_TOKENS.stewards)),
      tokenDelSito: await accessOutcome(await call(env, route.method, route.path, SITE_MEMBER_TOKEN)),
    };
    const expectedFor = (role: keyof typeof APP_TOKENS) => (appRoleAllowed(route.access, role) ? 'ammesso' : '403 missing-role');
    expect(outcomes).toEqual({
      senzaToken: '401 not-signed-in',
      tokenNonValido: '401 not-signed-in',
      senzaRuolo: '403 missing-role',
      organization: expectedFor('organization'),
      raceControl: expectedFor('raceControl'),
      stewards: expectedFor('stewards'),
      tokenDelSito: '401 not-signed-in',
    });
  });

  it('con Discord non raggiungibile le rotte dell\'app rispondono 503, senza far passare la richiesta', async () => {
    for (const route of appRoutes) {
      const response = await call(env, route.method, route.path, 'token-discord-down');
      expect([routeKey(route), response.status, await errorCodeOf(response)]).toEqual([routeKey(route), 503, 'discord-unavailable']);
    }
  });
});

describe('matrice dei permessi: rotte del sito', () => {
  const siteRoutes = PROTECTED_ROUTES.filter((route) => route.access === 'site');

  it.each(siteRoutes.map((route) => [routeKey(route), route] as const))('%s', async (_name, route) => {
    const outcomes = {
      senzaToken: await accessOutcome(await call(env, route.method, route.path)),
      tokenDellApp: await accessOutcome(await call(env, route.method, route.path, APP_TOKENS.organization)),
      nonMembroDelServer: await accessOutcome(await call(env, route.method, route.path, SITE_OUTSIDER_TOKEN)),
      membroDelServer: await accessOutcome(await call(env, route.method, route.path, SITE_MEMBER_TOKEN)),
    };
    expect(outcomes).toEqual({
      senzaToken: '401 invalid-grant',
      tokenDellApp: '401 invalid-grant',
      nonMembroDelServer: '403 not-guild-member',
      membroDelServer: 'ammesso',
    });
  });
});

describe('rotte pubbliche', () => {
  it.each(PUBLIC_ROUTES.map((route) => [routeKey(route), route] as const))('%s risponde senza accesso', async (_name, route) => {
    const response = await call(env, route.method, route.path);
    expect(await accessOutcome(response)).toBe('ammesso');
    expect(response.status).not.toBe(401);
  });
});

describe('completezza della matrice', () => {
  it('l\'elenco dei percorsi possibili si ferma davanti a un costrutto che non conosce, invece di saltarlo', () => {
    expect(expandPathPattern('^\\/races\\/(\\d{1,9})(?:\\/(video|review))?$', [])).toEqual(['/races/1/video', '/races/1/review', '/races/1']);
    expect(() => expandPathPattern('^\\/races\\/(\\w+)$', [])).toThrow('Costrutto non gestito');
    expect(() => expandPathPattern('^\\/races\\/\\d+$', [])).toThrow('Costrutto non gestito');
    expect(() => expandPathPattern('^\\/[a-z0-9]+$', [])).toThrow('Costrutto non gestito');
  });

  /** Una rotta esiste se non risponde «404 not-found» né 405 (con id 1 e i dati di esempio, le rotte pubbliche trovano i dati). */
  async function discoverRoutes() {
    const discovered: { key: string; status: number }[] = [];
    for (const path of candidatePathsIn(appTextOf())) {
      for (const method of HTTP_METHODS) {
        const response = await call(env, method, path);
        const isMissing = response.status === 405 || (response.status === 404 && (await errorCodeOf(response)) === 'not-found');
        if (!isMissing) discovered.push({ key: `${method} ${path}`, status: response.status });
      }
    }
    return discovered;
  }

  it('ogni rotta di app.ts è nella tabella dei ruoli o tra le rotte pubbliche, e viceversa', async () => {
    const discovered = await discoverRoutes();
    const catalogued = [...PROTECTED_ROUTES, ...PUBLIC_ROUTES].map(routeKey);
    const notCatalogued = discovered.map((route) => route.key).filter((key) => !catalogued.includes(key));
    const notFound = catalogued.filter((key) => !discovered.some((route) => route.key === key));
    expect({ notCatalogued, notFound }).toEqual({ notCatalogued: [], notFound: [] });
    // Nessuna rotta compare due volte.
    expect(new Set(catalogued).size).toBe(catalogued.length);
  });

  it('senza token le rotte protette rispondono 401 e quelle pubbliche no', async () => {
    const discovered = await discoverRoutes();
    const publicKeys = PUBLIC_ROUTES.map(routeKey);
    const misclassified = discovered.filter((route) => (route.status === 401) === publicKeys.includes(route.key)).map((route) => `${route.key} → ${route.status}`);
    expect(misclassified).toEqual([]);
  });
});
