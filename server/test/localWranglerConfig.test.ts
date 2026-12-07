import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_DATABASE_ID, parseJsonc } from '../scripts/localDatabaseGuard';

/**
 * wrangler.local.jsonc (sviluppo in locale) è una copia ridotta di wrangler.jsonc: wrangler non permette di
 * estendere un file, quindi qui si controlla che la copia non resti indietro e che non possa toccare i servizi online.
 */
interface WranglerConfig {
  readonly main: string;
  readonly compatibility_date: string;
  readonly assets: unknown;
  readonly d1_databases: readonly { readonly binding: string; readonly database_name: string; readonly database_id: string; readonly migrations_dir: string; readonly remote?: boolean }[];
  readonly r2_buckets: readonly { readonly binding: string; readonly remote?: boolean }[];
  readonly ai?: unknown;
  readonly vars: Record<string, string>;
}

const readConfig = (fileName: string) => parseJsonc<WranglerConfig>(readFileSync(join(import.meta.dirname, '..', fileName), 'utf8'));
const production = readConfig('wrangler.jsonc');
const local = readConfig('wrangler.local.jsonc');

describe('configurazione del server locale (wrangler.local.jsonc)', () => {
  it('serve lo stesso codice e lo stesso sito della produzione, con gli stessi percorsi delle API', () => {
    expect(local.main).toBe(production.main);
    expect(local.compatibility_date).toBe(production.compatibility_date);
    expect(local.assets).toEqual(production.assets);
  });

  it('usa un database D1 con lo stesso binding e le stesse migrazioni, ma con un ID finto', () => {
    const [localDatabase] = local.d1_databases;
    const [productionDatabase] = production.d1_databases;
    expect(local.d1_databases).toHaveLength(1);
    expect(localDatabase).toMatchObject({ binding: productionDatabase?.binding, database_name: productionDatabase?.database_name, migrations_dir: productionDatabase?.migrations_dir });
    expect(localDatabase?.database_id).toBe(LOCAL_DATABASE_ID);
    expect(localDatabase?.database_id).not.toBe(productionDatabase?.database_id);
  });

  it('non ha Workers AI né binding remoti: R2 solo simulato in locale', () => {
    expect(local.ai).toBeUndefined();
    expect([...local.d1_databases, ...local.r2_buckets].some((binding) => binding.remote === true)).toBe(false);
    expect(local.r2_buckets.map((bucket) => bucket.binding)).toEqual(['PROTEST_VIDEOS', 'RACE_REPORTS']);
  });

  it('ha le stesse variabili della produzione, ma senza gli ID del server Discord e dei ruoli veri', () => {
    expect(Object.keys(local.vars).sort()).toEqual(Object.keys(production.vars).sort());
    expect(local.vars.DISCORD_APPLICATION_ID).toBe(production.vars.DISCORD_APPLICATION_ID);
    expect(local.vars.DISCORD_SITE_APPLICATION_ID).toBe(production.vars.DISCORD_SITE_APPLICATION_ID);
    for (const key of ['DISCORD_GUILD_ID', 'DISCORD_ORGANIZATION_ROLE_ID', 'DISCORD_REQUIRED_ROLE_ID', 'DISCORD_STEWARDS_ROLE_ID']) {
      expect(local.vars[key]).not.toBe(production.vars[key]);
      expect(local.vars[key]).not.toMatch(/^\d+$/);
    }
  });
});
