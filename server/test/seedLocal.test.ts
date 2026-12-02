import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { findLocalDatabaseProblems, LOCAL_DATABASE_ID, localWranglerArguments } from '../scripts/localDatabaseGuard';
import { buildSeedSql, readSeedDiscordIds } from '../scripts/seedLocalData';
import { createMigratedSqliteDatabase } from './support/inMemorySqlDatabase';
import { createTestEnv, getPath } from './support/testApp';

const readServerFile = (fileName: string) => readFileSync(join(import.meta.dirname, '..', fileName), 'utf8');
const localConfigText = readServerFile('wrangler.local.jsonc');
const productionConfigText = readServerFile('wrangler.jsonc');
const NO_DISCORD_IDS = { channelIds: [], roleIds: [] };

describe('protezione degli script sul database locale', () => {
  const check = (commandLineArguments: string[], localText: string | null = localConfigText) =>
    findLocalDatabaseProblems({ commandLineArguments, localConfigText: localText, productionConfigText });

  it('parte con la configurazione locale del progetto e nessun argomento', () => {
    expect(check([])).toEqual([]);
  });

  it.each([['--remote'], ['--env', 'production'], ['--env=production'], ['-c', 'wrangler.jsonc'], ['--config=wrangler.jsonc'], ['--preview']])(
    'si rifiuta con %s',
    (...commandLineArguments) => {
      expect(check(commandLineArguments).join()).toContain('argomenti non ammessi');
    },
  );

  it('si rifiuta se manca la configurazione locale', () => {
    expect(check([], null).join()).toContain('manca wrangler.local.jsonc');
  });

  it("si rifiuta se la configurazione locale ha l'ID del database online o un altro ID", () => {
    const productionId = /"database_id": "([^"]+)"/.exec(productionConfigText)?.[1] ?? '';
    const withProductionId = localConfigText.replace(LOCAL_DATABASE_ID, productionId);
    expect(check([], withProductionId)).toEqual(expect.arrayContaining([expect.stringContaining("l'ID del database online")]));
    expect(check([], localConfigText.replace(LOCAL_DATABASE_ID, '11111111-1111-1111-1111-111111111111')).join()).toContain("non ha l'ID locale");
  });

  it('si rifiuta se la configurazione locale contiene un binding remoto', () => {
    const withRemote = localConfigText.replace('"binding": "PROTEST_VIDEOS",', '"binding": "PROTEST_VIDEOS", "remote": true,');
    expect(check([], withRemote).join()).toContain('"remote": true');
  });

  it('wrangler riceve sempre --local e la configurazione locale, mai --remote', () => {
    const wranglerArguments = localWranglerArguments('seed.sql');
    expect(wranglerArguments).toEqual(expect.arrayContaining(['--local', '--config', 'wrangler.local.jsonc']));
    expect(wranglerArguments).not.toContain('--remote');
  });
});

describe('ID Discord degli equipaggi di prova da server/.dev.vars', () => {
  it('legge solo le due chiavi dei dati di esempio, per nome', () => {
    const devVars = [
      'DISCORD_BOT_TOKEN=segreto-che-non-deve-uscire',
      'DISCORD_GUILD_ID=123456789012345678',
      'SEED_CREW_CHANNEL_IDS=111111111111111111, 222222222222222222',
      'SEED_CREW_ROLE_IDS="333333333333333333"',
    ].join('\n');
    const { ids, problems } = readSeedDiscordIds(devVars);
    expect(problems).toEqual([]);
    expect(ids).toEqual({ channelIds: ['111111111111111111', '222222222222222222'], roleIds: ['333333333333333333'] });
    expect(JSON.stringify(ids)).not.toContain('segreto');
  });

  it('senza file o senza chiavi gli equipaggi restano senza canale e ruolo', () => {
    expect(readSeedDiscordIds(null)).toEqual({ ids: NO_DISCORD_IDS, problems: [] });
    expect(readSeedDiscordIds('SEED_CREW_CHANNEL_IDS=\n')).toEqual({ ids: NO_DISCORD_IDS, problems: [] });
  });

  it('segnala i valori che non sono ID Discord', () => {
    expect(readSeedDiscordIds('SEED_CREW_ROLE_IDS=canale-sbagliato').problems.join()).toContain('canale-sbagliato');
  });
});

describe('dati di esempio', () => {
  it('rispettano lo schema di tutte le migrazioni e si possono riscrivere più volte', () => {
    const database = createMigratedSqliteDatabase();
    const seedSql = buildSeedSql('2026-12-02', { channelIds: ['111111111111111111'], roleIds: ['222222222222222222'] });
    database.exec(seedSql);
    database.exec(seedSql);
    const count = (table: string) => (database.prepare(`SELECT COUNT(*) AS rows FROM ${table}`).get() as { rows: number }).rows;
    expect([count('championships'), count('crews'), count('cars'), count('tracks'), count('races'), count('race_results'), count('race_qualifying')]).toEqual([1, 6, 4, 3, 3, 12, 12]);
    expect([count('driver_swaps'), count('penalties'), count('disconnection_tickets')]).toEqual([4, 1, 1]);
    expect(database.prepare('SELECT discord_channel_id AS channel, discord_role_id AS role FROM crews WHERE id = 1').get()).toEqual({
      channel: '111111111111111111',
      role: '222222222222222222',
    });
    expect((database.prepare('SELECT COUNT(*) AS rows FROM crews WHERE discord_channel_id IS NULL').get() as { rows: number }).rows).toBe(5);
  });

  it('le gare si leggono dalle pagine pubbliche del sito, senza accesso', async () => {
    const env = createTestEnv();
    // Una istruzione alla volta: l'interfaccia del database esegue singole istruzioni, come D1.
    for (const statement of buildSeedSql('2026-12-02', NO_DISCORD_IDS).split(/;\n/).map((text) => text.replace(/^(--.*\n)+/, '').trim()).filter(Boolean)) {
      await env.CREWS_DB.prepare(statement).run();
    }
    const handleRequest = createApp(() => Promise.resolve({ status: 'invalid-token' }));

    const list = (await (await handleRequest(getPath('/public/races'), env)).json()) as { races: { name: string; raceDate: string; endDate: string; endTime: string }[] };
    expect(list.races.map((race) => [race.name, race.raceDate, race.endDate, race.endTime])).toEqual([
      ['Gara 3', '2026-12-09', '2026-12-10', '00:00'],
      ['Gara 2', '2026-11-25', '2026-11-26', '00:00'],
      ['Gara 1', '2026-11-18', '2026-11-19', '00:00'],
    ]);
    const detail = (await (await handleRequest(getPath('/public/races/2'), env)).json()) as { race: { results: { crewName: string; penaltyMs: number | null }[] } };
    expect(detail.race.results).toHaveLength(6);
    expect(detail.race.results.find((result) => result.crewName === 'Sviluppo Team')?.penaltyMs).toBe(5_000);
  });
});
