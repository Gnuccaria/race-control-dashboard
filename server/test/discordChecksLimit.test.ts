import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createDiscordMembershipChecker } from '../src/auth/authorizeRequest';
import { clearVerifiedMembershipsForTests } from '../src/auth/discordMembership';
import { clearMemberRolesForTests } from '../src/discord/guildMemberLookup';
import type { Env, RateLimiter } from '../src/env';
import { clearSiteMembersForTests } from '../src/siteAuth/siteDiscordAuth';
import { createCountingLimiter, createFailingLimiter } from './support/fakeRateLimiter';
import { createTestEnv, readError } from './support/testApp';

const USER = { id: '80351110224678912', username: 'niko_rc' };
const CLIENT_IP = '203.0.113.7';

/**
 * Discord simulato senza bot. Ogni token "token-…" è dell'app (app-1), ogni "site-…" del sito (site-app-1);
 * "…-expired" riceve 401, tutti gli altri sono membri con il ruolo Organizzazione.
 */
function fakeDiscord() {
  const calls: string[] = [];
  const discordFetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input).replace('https://discord.com/api/v10', '');
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
    calls.push(url);
    if (url === '/oauth2/@me') {
      if (token.endsWith('-expired')) return new Response('{}', { status: 401 });
      const application = token.startsWith('site-') ? 'site-app-1' : 'app-1';
      return new Response(JSON.stringify({ application: { id: application }, scopes: ['identify', 'guilds.members.read'], user: USER }), { status: 200 });
    }
    if (url === '/users/@me/guilds/guild-1/member') return new Response(JSON.stringify({ nick: null, roles: ['role-organization'], user: USER }), { status: 200 });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { calls, discordFetch };
}

function appWith(discordChecks: RateLimiter | undefined) {
  const discord = fakeDiscord();
  const handleRequest = createApp(createDiscordMembershipChecker(discord.discordFetch), discord.discordFetch);
  const env: Env = { ...createTestEnv(), ...(discordChecks && { RATE_LIMIT_DISCORD_CHECKS: discordChecks }) };
  const send = (path: string, token: string) =>
    handleRequest(new Request(`https://race-control-api.test${path}`, { headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': CLIENT_IP } }), env);
  return { discord, send };
}

const SIDES = [
  { side: 'app', prefix: 'token', path: '/crews', okStatus: 200, invalidStatus: 401 },
  { side: 'sito', prefix: 'site', path: '/public/discord/me', okStatus: 200, invalidStatus: 401 },
] as const;

describe('limite delle verifiche verso Discord', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    clearVerifiedMembershipsForTests();
    clearMemberRolesForTests();
    clearSiteMembersForTests();
  });

  it.each(SIDES)('$side: 60 token nuovi verificati, il 61° riceve 429 senza chiamare Discord; i token in memoria non consumano il limite', async ({ prefix, path, okStatus, invalidStatus }) => {
    const limiter = createCountingLimiter(60);
    const { discord, send } = appWith(limiter);

    // Un token riuscito e uno rifiutato, poi 58 token nuovi: 60 verifiche in tutto.
    expect((await send(path, `${prefix}-remembered`)).status).toBe(okStatus);
    expect((await send(path, `${prefix}-expired`)).status).toBe(invalidStatus);
    for (let index = 0; index < 58; index += 1) expect((await send(path, `${prefix}-nuovo-${index}`)).status).toBe(okStatus);
    expect(limiter.countOf(CLIENT_IP)).toBe(60);

    const callsBefore = discord.calls.length;
    const blocked = await send(path, `${prefix}-ancora-un-altro`);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    expect(await readError(blocked)).toBe('too-many-requests');
    expect(discord.calls.length).toBe(callsBefore);

    // Esito riuscito ed esito negativo in memoria: stessa risposta di prima, senza Discord né limite.
    const countBefore = limiter.countOf(CLIENT_IP);
    expect((await send(path, `${prefix}-remembered`)).status).toBe(okStatus);
    expect((await send(path, `${prefix}-expired`)).status).toBe(invalidStatus);
    expect(discord.calls.length).toBe(callsBefore);
    expect(limiter.countOf(CLIENT_IP)).toBe(countBefore);
  });

  it.each(SIDES)('$side: il rifiuto per limite non si memorizza', async ({ prefix, path, okStatus }) => {
    let allow = false;
    const limiter: RateLimiter = { limit: () => Promise.resolve({ success: allow }) };
    const { send } = appWith(limiter);
    expect((await send(path, `${prefix}-dopo`)).status).toBe(429);
    allow = true;
    expect((await send(path, `${prefix}-dopo`)).status).toBe(okStatus);
  });

  it.each(SIDES)('$side: senza binding la verifica parte', async ({ prefix, path, okStatus }) => {
    const { discord, send } = appWith(undefined);
    expect((await send(path, `${prefix}-senza-limite`)).status).toBe(okStatus);
    expect(discord.calls.length).toBeGreaterThan(0);
  });

  it.each(SIDES)('$side: con il limitatore in errore la verifica parte', async ({ prefix, path, okStatus }) => {
    const { discord, send } = appWith(createFailingLimiter());
    expect((await send(path, `${prefix}-limitatore-guasto`)).status).toBe(okStatus);
    expect(discord.calls.length).toBeGreaterThan(0);
  });
});
