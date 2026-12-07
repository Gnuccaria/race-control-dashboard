import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseJsonc } from '../scripts/localDatabaseGuard';

/** I limiti di frequenza (binding `ratelimits`) sono uguali nella configurazione online e in quella locale. */
interface RateLimitBinding {
  readonly name: string;
  readonly namespace_id: string;
  readonly simple: { readonly limit: number; readonly period: number };
}

const readRateLimits = (fileName: string) =>
  parseJsonc<{ readonly ratelimits?: readonly RateLimitBinding[] }>(readFileSync(join(import.meta.dirname, '..', fileName), 'utf8')).ratelimits;

describe('limiti di frequenza in wrangler', () => {
  it('quattro limiti per IP a finestre di 60 s, con le soglie della spec', () => {
    expect(readRateLimits('wrangler.jsonc')).toEqual([
      { name: 'RATE_LIMIT_TOKEN_ROUTES', namespace_id: '1001', simple: { limit: 1200, period: 60 } },
      { name: 'RATE_LIMIT_SITE_SIGN_IN', namespace_id: '1002', simple: { limit: 10, period: 60 } },
      { name: 'RATE_LIMIT_RACE_REPORT', namespace_id: '1003', simple: { limit: 20, period: 60 } },
      { name: 'RATE_LIMIT_DISCORD_CHECKS', namespace_id: '1004', simple: { limit: 60, period: 60 } },
    ]);
  });

  it('wrangler.local.jsonc ha gli stessi limiti', () => {
    expect(readRateLimits('wrangler.local.jsonc')).toEqual(readRateLimits('wrangler.jsonc'));
  });
});
