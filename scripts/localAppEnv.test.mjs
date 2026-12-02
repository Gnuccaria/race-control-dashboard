import { describe, expect, it } from 'vitest';

import { DISCORD_ID_ENV_KEYS, LOCAL_SERVER_URL as APP_LOCAL_SERVER_URL } from '../src/config/appServerMode.ts';
import {
  buildLocalAppEnv,
  buildOnlineAppEnv,
  DISCORD_ID_KEY_MAP,
  LOCAL_SERVER_URL,
  pickVarsByName,
  readLocalDiscordIds,
} from './localAppEnv.mjs';

// Contenuto finto di server/.dev.vars, con un token e altre chiavi che non devono mai uscire.
const FAKE_SECRET = 'token-segretissimo-del-bot-123';
const FAKE_VARS_FILE = [
  '# commento',
  `DISCORD_BOT_TOKEN=${FAKE_SECRET}`,
  'DISCORD_GUILD_ID=111111111111111111',
  'DISCORD_ORGANIZATION_ROLE_ID="222222222222222222"',
  "DISCORD_REQUIRED_ROLE_ID='333333333333333333'",
  'DISCORD_STEWARDS_ROLE_ID = 444444444444444444',
  'SEED_CREW_CHANNEL_IDS=555,666',
  'ALTRA_CHIAVE=valore-qualunque',
  'VITE_INIETTATA=non-deve-passare',
].join('\r\n');

describe('ambiente di desktop:dev:local', () => {
  it('legge dal file solo le chiavi chieste, per nome', () => {
    expect(pickVarsByName(FAKE_VARS_FILE, ['DISCORD_GUILD_ID'])).toEqual({ DISCORD_GUILD_ID: '111111111111111111' });
  });

  it('ricava i quattro ID di prova; DISCORD_REQUIRED_ROLE_ID è il ruolo Direttore Gara', () => {
    expect(readLocalDiscordIds(FAKE_VARS_FILE)).toEqual({
      ids: {
        VITE_DISCORD_GUILD_ID: '111111111111111111',
        VITE_DISCORD_ORGANIZATION_ROLE_ID: '222222222222222222',
        VITE_DISCORD_RACE_CONTROL_ROLE_ID: '333333333333333333',
        VITE_DISCORD_STEWARDS_ROLE_ID: '444444444444444444',
      },
      missingKeys: [],
    });
  });

  it('il token del bot e il resto del file non arrivano mai all\'ambiente di Vite o Tauri', () => {
    const { ids } = readLocalDiscordIds(FAKE_VARS_FILE);
    const terminalEnv = {
      PATH: '/usr/bin',
      DISCORD_BOT_TOKEN: FAKE_SECRET,
      VITE_CREW_API_URL: 'https://race-control-api.esempio.workers.dev',
      VITE_DISCORD_GUILD_ID: '1569698028938600458',
      vite_minuscolo: 'x',
    };
    const env = buildLocalAppEnv(terminalEnv, ids);
    expect(env).toEqual({
      PATH: '/usr/bin',
      VITE_CREW_API_URL: 'http://127.0.0.1:8787',
      VITE_APP_SERVER: 'local',
      ...ids,
    });
    const serialized = JSON.stringify(env);
    for (const forbidden of [FAKE_SECRET, 'DISCORD_BOT_TOKEN', 'SEED_CREW', 'ALTRA_CHIAVE', 'valore-qualunque', 'VITE_INIETTATA', 'workers.dev']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('se un ID manca, è vuoto o è un segnaposto lo segnala (lo script si ferma)', () => {
    expect(readLocalDiscordIds('').missingKeys).toEqual(Object.keys(DISCORD_ID_KEY_MAP));
    const withPlaceholder = FAKE_VARS_FILE.replace('DISCORD_GUILD_ID=111111111111111111', 'DISCORD_GUILD_ID=id-del-server-di-prova');
    expect(readLocalDiscordIds(withPlaceholder).missingKeys).toEqual(['DISCORD_GUILD_ID']);
    const withEmpty = FAKE_VARS_FILE.replace('DISCORD_STEWARDS_ROLE_ID = 444444444444444444', 'DISCORD_STEWARDS_ROLE_ID=');
    expect(readLocalDiscordIds(withEmpty).missingKeys).toEqual(['DISCORD_STEWARDS_ROLE_ID']);
  });

  it('usa le stesse variabili e lo stesso indirizzo dell\'app', () => {
    expect(Object.values(DISCORD_ID_KEY_MAP).sort()).toEqual(Object.values(DISCORD_ID_ENV_KEYS).sort());
    expect(DISCORD_ID_KEY_MAP.DISCORD_REQUIRED_ROLE_ID).toBe(DISCORD_ID_ENV_KEYS.raceControlRoleId);
    expect(LOCAL_SERVER_URL).toBe(APP_LOCAL_SERVER_URL);
  });
});

describe('ambiente di desktop:dev:online', () => {
  it('toglie gli ID Discord del terminale (valgono quelli veri) e imposta la modalità online', () => {
    const env = buildOnlineAppEnv(
      { PATH: '/usr/bin', VITE_DISCORD_GUILD_ID: 'guild-di-prova', DISCORD_BOT_TOKEN: FAKE_SECRET },
      'https://race-control-api.esempio.workers.dev',
    );
    expect(env).toEqual({ PATH: '/usr/bin', VITE_CREW_API_URL: 'https://race-control-api.esempio.workers.dev', VITE_APP_SERVER: 'online' });
  });
});
