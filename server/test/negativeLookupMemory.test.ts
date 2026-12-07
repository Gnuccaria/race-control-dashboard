import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { checkDiscordMembership, clearVerifiedMembershipsForTests } from '../src/auth/discordMembership';
import { clearMemberRolesForTests, lookupGuildMember } from '../src/discord/guildMemberLookup';
import { clearSiteMembersForTests } from '../src/siteAuth/siteDiscordAuth';
import { createTestEnv, readError } from './support/testApp';

const USER = { id: '80351110224678912', username: 'niko_rc' };
const SETTINGS = { applicationId: 'app-1', guildId: 'guild-1' };

/**
 * Discord simulato senza bot (si legge il membro con il token dell'utente). Esito per token:
 *   token-expired  → 401 da /oauth2/@me (token scaduto o inventato)
 *   token-foreign  → token di un'altra applicazione
 *   token-outsider → della nostra applicazione, ma l'utente non è nel server della lega
 *   token-down     → Discord risponde con un errore (520)
 *   token-member   → membro con il ruolo Organizzazione
 * Il token del sito vale per l'applicazione site-app-1: per ogni token "token-…" esiste anche "site-…".
 */
function fakeDiscord() {
  const calls: string[] = [];
  const discordFetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input).replace('https://discord.com/api/v10', '');
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
    calls.push(url);
    const kind = token.replace(/^(token|site)-/, '');
    const application = token.startsWith('site-') ? 'site-app-1' : 'app-1';
    // 520: errore di Discord senza nuovi tentativi automatici (503 farebbe aspettare il test qualche secondo).
    if (kind === 'down') return new Response('{}', { status: 520 });
    if (url === '/oauth2/@me') {
      if (kind === 'expired') return new Response('{}', { status: 401 });
      return new Response(JSON.stringify({ application: { id: kind === 'foreign' ? 'app-altra' : application }, scopes: ['identify', 'guilds.members.read'], user: USER }), { status: 200 });
    }
    if (url === '/users/@me/guilds/guild-1/member') {
      if (kind === 'outsider') return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ nick: null, roles: ['role-organization'], user: USER }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { calls, discordFetch };
}

function appWithDiscord(discordFetch: typeof fetch) {
  const handleRequest = createApp(
    (accessToken, env) =>
      checkDiscordMembership(
        accessToken,
        {
          applicationId: env.DISCORD_APPLICATION_ID,
          guildId: env.DISCORD_GUILD_ID,
          organizationRoleId: env.DISCORD_ORGANIZATION_ROLE_ID,
          raceControlRoleId: env.DISCORD_REQUIRED_ROLE_ID,
          stewardsRoleId: env.DISCORD_STEWARDS_ROLE_ID,
        },
        discordFetch,
      ),
    discordFetch,
  );
  const env = createTestEnv();
  return {
    crews: (authorization: string) => handleRequest(new Request('https://race-control-api.test/crews', { headers: { Authorization: authorization } }), env),
    profile: (authorization: string) => handleRequest(new Request('https://race-control-api.test/public/discord/me', { headers: { Authorization: authorization } }), env),
  };
}

const MINUTE = 60 * 1000;
const advanceClock = (milliseconds: number) => vi.setSystemTime(new Date(Date.now() + milliseconds));

describe('token di forma non valida', () => {
  afterEach(() => {
    clearVerifiedMembershipsForTests();
    clearMemberRolesForTests();
    clearSiteMembersForTests();
  });

  const INVALID_AUTHORIZATIONS = ['Bearer !!!', `Bearer ${'a'.repeat(201)}`, 'Bearer abc"def', 'Bearer abc def'];

  it.each(INVALID_AUTHORIZATIONS)('app: %s → 401 not-signed-in senza chiamare Discord', async (authorization) => {
    const discord = fakeDiscord();
    const response = await appWithDiscord(discord.discordFetch).crews(authorization);
    expect(response.status).toBe(401);
    expect(await readError(response)).toBe('not-signed-in');
    expect(discord.calls).toEqual([]);
  });

  it.each(INVALID_AUTHORIZATIONS)('sito: %s → 401 invalid-grant senza chiamare Discord', async (authorization) => {
    const discord = fakeDiscord();
    const response = await appWithDiscord(discord.discordFetch).profile(authorization);
    expect(response.status).toBe(401);
    expect(await readError(response)).toBe('invalid-grant');
    expect(discord.calls).toEqual([]);
  });
});

describe('esiti negativi della verifica in memoria', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearVerifiedMembershipsForTests();
    clearMemberRolesForTests();
    clearSiteMembersForTests();
  });

  it.each(['token-expired', 'token-foreign'])('%s: rifiutato una volta sola per 5 minuti, poi Discord si interroga di nuovo', async (token) => {
    const discord = fakeDiscord();
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, token)).toEqual({ status: 'invalid-token' });
    const callsAfterFirst = discord.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    advanceClock(5 * MINUTE - 1000);
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, token)).toEqual({ status: 'invalid-token' });
    expect(discord.calls).toHaveLength(callsAfterFirst);

    advanceClock(2000);
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, token)).toEqual({ status: 'invalid-token' });
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('not-member: in memoria 1 minuto, poi Discord si interroga di nuovo', async () => {
    const discord = fakeDiscord();
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-outsider')).toEqual({ status: 'not-member' });
    const callsAfterFirst = discord.calls.length;

    advanceClock(MINUTE - 1000);
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-outsider')).toEqual({ status: 'not-member' });
    expect(discord.calls).toHaveLength(callsAfterFirst);

    advanceClock(2000);
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-outsider')).toEqual({ status: 'not-member' });
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('unavailable: mai in memoria, la richiesta dopo interroga di nuovo Discord', async () => {
    const discord = fakeDiscord();
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-down')).toEqual({ status: 'unavailable' });
    const callsAfterFirst = discord.calls.length;
    expect(await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-down')).toEqual({ status: 'unavailable' });
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('il rifiuto vale per la sola applicazione: lo stesso token per un’altra applicazione interroga Discord', async () => {
    const discord = fakeDiscord();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    const callsAfterFirst = discord.calls.length;
    await lookupGuildMember(discord.discordFetch, { ...SETTINGS, applicationId: 'site-app-1' }, 'token-expired');
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('il rifiuto vale per il solo server Discord: lo stesso token per un altro server interroga Discord', async () => {
    const discord = fakeDiscord();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    const callsAfterFirst = discord.calls.length;
    await lookupGuildMember(discord.discordFetch, { ...SETTINGS, guildId: 'guild-2' }, 'token-expired');
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it.each([
    ['clearVerifiedMembershipsForTests', clearVerifiedMembershipsForTests],
    ['clearSiteMembersForTests', clearSiteMembersForTests],
  ])('svuotata anche da %s', async (_name, clear) => {
    const discord = fakeDiscord();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    const callsAfterFirst = discord.calls.length;
    clear();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('svuotata da clearMemberRolesForTests', async () => {
    const discord = fakeDiscord();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    const callsAfterFirst = discord.calls.length;
    clearMemberRolesForTests();
    await lookupGuildMember(discord.discordFetch, SETTINGS, 'token-expired');
    expect(discord.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('app: lo stesso token rifiutato riceve la stessa risposta senza nuove chiamate a Discord', async () => {
    const discord = fakeDiscord();
    const app = appWithDiscord(discord.discordFetch);
    for (const [token, status, code] of [
      ['token-expired', 401, 'not-signed-in'],
      ['token-foreign', 401, 'not-signed-in'],
      ['token-outsider', 403, 'missing-role'],
    ] as const) {
      const first = await app.crews(`Bearer ${token}`);
      expect([first.status, await readError(first)]).toEqual([status, code]);
      const callsAfterFirst = discord.calls.length;
      const second = await app.crews(`Bearer ${token}`);
      expect([second.status, await readError(second)]).toEqual([status, code]);
      expect(discord.calls).toHaveLength(callsAfterFirst);
    }
  });

  it('sito: lo stesso token rifiutato riceve la stessa risposta senza nuove chiamate a Discord', async () => {
    const discord = fakeDiscord();
    const app = appWithDiscord(discord.discordFetch);
    for (const [token, status, code] of [
      ['site-expired', 401, 'invalid-grant'],
      ['site-foreign', 401, 'invalid-grant'],
      ['site-outsider', 403, 'not-guild-member'],
    ] as const) {
      const first = await app.profile(`Bearer ${token}`);
      expect([first.status, await readError(first)]).toEqual([status, code]);
      const callsAfterFirst = discord.calls.length;
      const second = await app.profile(`Bearer ${token}`);
      expect([second.status, await readError(second)]).toEqual([status, code]);
      expect(discord.calls).toHaveLength(callsAfterFirst);
    }
  });

  it('un token valido non è toccato dai rifiuti degli altri token', async () => {
    const discord = fakeDiscord();
    const app = appWithDiscord(discord.discordFetch);
    for (const token of ['token-expired', 'token-foreign', 'token-outsider']) await app.crews(`Bearer ${token}`);
    const callsBefore = discord.calls.length;
    const response = await app.crews('Bearer token-member');
    expect(response.status).toBe(200);
    expect(discord.calls.length).toBeGreaterThan(callsBefore);
  });
});
