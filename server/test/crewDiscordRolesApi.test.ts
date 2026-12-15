import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/env';
import { clearGuildRoleNamesForTests } from '../src/siteAuth/discordGuildRoles';
import { createTestEnv, crewDetails, getPath, MEMBERSHIPS, sendJson } from './support/testApp';

/** Ruoli del server Discord di prova come li restituisce Discord: @everyone ha l'ID del server. */
const GUILD_ROLES = [
  { id: '1571641908688588902', name: 'direttore gara', managed: false },
  { id: '1571641908688588944', name: '#44 Firestarter Project', managed: false },
  { id: 'guild-1', name: '@everyone', managed: false },
  { id: '1571641908688588963', name: '#16 Vez Team Lime', managed: false },
  { id: '1571641908688588901', name: 'Michael Masi', managed: true },
  { id: '1571641908688588905', name: '#5 Apex Racing', managed: false },
];

describe('GET /crews/discord-roles', () => {
  let env: Env;
  let handleRequest: ReturnType<typeof createApp>;
  let botStatus: number;
  let botCalls: number;

  const discordFetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const authorization = new Headers(init?.headers).get('Authorization');
    if (String(input).endsWith('/guilds/guild-1/roles') && authorization === 'Bot bot-token') {
      botCalls += 1;
      return new Response(JSON.stringify(GUILD_ROLES), { status: botStatus });
    }
    return new Response('{}', { status: 401 });
  }) as typeof fetch;

  const readRoles = (token: string) => handleRequest(getPath('/crews/discord-roles', token), env);

  beforeEach(() => {
    clearGuildRoleNamesForTests();
    botStatus = 200;
    botCalls = 0;
    env = { ...createTestEnv(), DISCORD_BOT_TOKEN: 'bot-token' };
    handleRequest = createApp((accessToken) => Promise.resolve(MEMBERSHIPS[accessToken] ?? { status: 'invalid-token' }), discordFetch);
  });

  it('l’Organizzazione riceve i ruoli del server ordinati per nome, senza @everyone né i ruoli delle integrazioni', async () => {
    const response = await readRoles('token-organization');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      // Ordine per nome, con i numeri confrontati come numeri: #5 prima di #16.
      roles: [
        { id: '1571641908688588905', name: '#5 Apex Racing', linkedCrew: null },
        { id: '1571641908688588963', name: '#16 Vez Team Lime', linkedCrew: null },
        { id: '1571641908688588944', name: '#44 Firestarter Project', linkedCrew: null },
        { id: '1571641908688588902', name: 'direttore gara', linkedCrew: null },
      ],
    });
  });

  it('per ogni ruolo indica l’equipaggio a cui è già collegato', async () => {
    const created = await handleRequest(
      sendJson('POST', '/crews', { name: 'Vez Team Lime', number: 16, ...crewDetails(1), discordRoleId: '1571641908688588963' }, 'token-director'),
      env,
    );
    expect(created.status).toBe(201);
    const { roles } = (await (await readRoles('token-organization')).json()) as { roles: { id: string; linkedCrew: unknown }[] };
    expect(roles.find((role) => role.id === '1571641908688588963')?.linkedCrew).toEqual({ id: 1, number: 16, name: 'Vez Team Lime' });
    expect(roles.find((role) => role.id === '1571641908688588944')?.linkedCrew).toBeNull();
  });

  it('i ruoli restano in memoria: la seconda lettura non richiama il bot', async () => {
    await readRoles('token-organization');
    await readRoles('token-director');
    expect(botCalls).toBe(1);
  });

  it('solo l’Organizzazione: gli altri ruoli dell’app ricevono 403, senza accesso 401', async () => {
    expect((await readRoles('token-race-control')).status).toBe(403);
    expect((await readRoles('token-steward')).status).toBe(403);
    expect((await handleRequest(getPath('/crews/discord-roles'), env)).status).toBe(401);
    expect(botCalls).toBe(0);
  });

  it('bot che non risponde o token mancante: 503 bot-unavailable', async () => {
    botStatus = 403;
    const refused = await readRoles('token-organization');
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: { code: 'bot-unavailable' } });

    clearGuildRoleNamesForTests();
    botStatus = 200;
    env = { ...env, DISCORD_BOT_TOKEN: undefined };
    expect(await (await readRoles('token-organization')).json()).toEqual({ error: { code: 'bot-unavailable' } });
  });

  it('accetta solo GET', async () => {
    const response = await handleRequest(new Request('https://race-control-api.test/crews/discord-roles', { method: 'POST' }), env);
    expect(response.status).toBe(405);
  });
});
