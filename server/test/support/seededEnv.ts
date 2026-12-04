import { buildSeedSql } from '../../scripts/seedLocalData';
import type { Env } from '../../src/env';
import { createTestEnv } from './testApp';

/**
 * Ambiente di prova con i dati di esempio di `npm run seed:local` (campionato, equipaggi, gare con id 1, 2, 3),
 * a data fissa: serve dove una rotta deve trovare dei dati per rispondere (es. /public/races/1).
 */
export async function createSeededEnv(today = '2026-12-02'): Promise<Env> {
  const env = createTestEnv();
  // Una istruzione alla volta: l'interfaccia del database esegue singole istruzioni, come D1.
  const statements = buildSeedSql(today, { channelIds: [], roleIds: [] })
    .split(/;\n/)
    .map((text) => text.replace(/^(--.*\n)+/, '').trim())
    .filter(Boolean);
  for (const statement of statements) await env.CREWS_DB.prepare(statement).run();
  return env;
}
