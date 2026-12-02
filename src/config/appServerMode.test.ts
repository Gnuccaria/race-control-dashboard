import { describe, expect, it } from 'vitest';
import {
  assertInstallerServerUrl,
  DEFAULT_DISCORD_IDS,
  DISCORD_ID_ENV_KEYS,
  isLocalAddress,
  resolveDiscordIds,
} from './appServerMode';
import { DISCORD_CONFIG } from './discordConfig';

const TEST_IDS = {
  VITE_DISCORD_GUILD_ID: 'guild-di-prova',
  VITE_DISCORD_ORGANIZATION_ROLE_ID: 'ruolo-org-di-prova',
  VITE_DISCORD_RACE_CONTROL_ROLE_ID: 'ruolo-dg-di-prova',
  VITE_DISCORD_STEWARDS_ROLE_ID: 'ruolo-commissari-di-prova',
};

describe('ID Discord dell\'app', () => {
  it('i predefiniti sono identici agli ID del server vero usati finora', () => {
    // Valori scritti qui uno per uno, non importati: se qualcuno li cambia per sbaglio, questo test fallisce.
    expect(DEFAULT_DISCORD_IDS).toEqual({
      guildId: '1569698028938600458',
      organizationRoleId: '1569700040602292346',
      raceControlRoleId: '1569716852886605844',
      stewardsRoleId: '1569718968183296130',
    });
  });

  it('senza variabili (installer, desktop:dev:online, test) usa i predefiniti', () => {
    expect(resolveDiscordIds({})).toEqual(DEFAULT_DISCORD_IDS);
    expect(resolveDiscordIds({ VITE_APP_SERVER: 'online' })).toEqual(DEFAULT_DISCORD_IDS);
    expect(DISCORD_CONFIG.guildId).toBe(DEFAULT_DISCORD_IDS.guildId);
    expect(DISCORD_CONFIG.applicationId).toBe('1570595596836937748');
  });

  it('in modalità locale usa gli ID di prova', () => {
    expect(resolveDiscordIds({ VITE_APP_SERVER: 'local', ...TEST_IDS })).toEqual({
      guildId: 'guild-di-prova',
      organizationRoleId: 'ruolo-org-di-prova',
      raceControlRoleId: 'ruolo-dg-di-prova',
      stewardsRoleId: 'ruolo-commissari-di-prova',
    });
  });

  it('in modalità locale, se manca un ID, si ferma senza ripiegare sugli ID veri', () => {
    expect(() => resolveDiscordIds({ VITE_APP_SERVER: 'local' })).toThrow(/mancano gli ID del server Discord di prova/);
    expect(() => resolveDiscordIds({ VITE_APP_SERVER: 'local', ...TEST_IDS, VITE_DISCORD_STEWARDS_ROLE_ID: undefined })).toThrow(
      /VITE_DISCORD_STEWARDS_ROLE_ID/,
    );
    expect(() => resolveDiscordIds({ VITE_APP_SERVER: 'local', ...TEST_IDS, VITE_DISCORD_GUILD_ID: '  ' })).toThrow(/VITE_DISCORD_GUILD_ID/);
  });

  it('ogni ID ha la sua variabile VITE_DISCORD_*', () => {
    expect(Object.keys(DISCORD_ID_ENV_KEYS).sort()).toEqual(Object.keys(DEFAULT_DISCORD_IDS).sort());
  });
});

describe('protezione dell\'installer', () => {
  it.each(['http://127.0.0.1:8787', 'http://localhost:8787/', 'https://LOCALHOST', 'http://[::1]:8787', '127.0.0.1:8787', 'localhost:8787'])(
    'riconosce %s come indirizzo locale e ferma la build',
    (serverUrl) => {
      expect(isLocalAddress(serverUrl)).toBe(true);
      expect(() => assertInstallerServerUrl(serverUrl)).toThrow(/Build dell'installer fermata/);
    },
  );

  it('lascia passare il server su Cloudflare', () => {
    expect(() => assertInstallerServerUrl('https://race-control-api.esempio.workers.dev')).not.toThrow();
    expect(isLocalAddress('https://localhost-api.esempio.workers.dev')).toBe(false);
  });
});
