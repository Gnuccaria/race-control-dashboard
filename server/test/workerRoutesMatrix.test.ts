import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_DISCORD_CALLBACK_PATH } from '../../shared/siteAuth';
import { appTextOf, candidatePathsIn, PROTECTED_ROUTES, PUBLIC_ROUTES } from './support/routeCatalog';

/**
 * Su Cloudflare sito e API hanno lo stesso indirizzo: passa dal Worker solo ciò che è in assets.run_worker_first,
 * il resto lo serve il sito. Completa workerRoutes.test.ts con tutti i percorsi, anche annidati
 * (/races/1/penalties/1, /public/protests/1/video…), e con le pagine del sito.
 */
const wranglerText = readFileSync(join(import.meta.dirname, '../wrangler.jsonc'), 'utf8');
const wrangler = JSON.parse(wranglerText.replace(/^\s*\/\/.*$/gm, '')) as { assets: { run_worker_first: string[] } };
const workerFirst = wrangler.assets.run_worker_first;
const workerFirstPatterns = workerFirst.map((pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
const reachesWorker = (path: string) => workerFirstPatterns.some((pattern) => pattern.test(path));

describe('run_worker_first e rotte del server', () => {
  it('elenco attuale dei prefissi serviti dal Worker', () => {
    expect(workerFirst).toEqual(['/public/*', '/crews*', '/races*', '/tracks*', '/cars*', '/championships*', '/disconnection-tickets*', '/protests*', '/health']);
  });

  it('ogni percorso che app.ts può servire passa dal Worker', () => {
    expect(candidatePathsIn(appTextOf()).filter((path) => !reachesWorker(path))).toEqual([]);
  });

  it('ogni rotta della matrice dei permessi passa dal Worker', () => {
    const paths = [...PROTECTED_ROUTES, ...PUBLIC_ROUTES].map((route) => route.path);
    expect(paths.filter((path) => !reachesWorker(path))).toEqual([]);
  });

  it('le pagine del sito restano al sito', () => {
    // Percorsi di site/src/router.tsx, con un id dove serve, e la pagina di ritorno da Discord.
    const sitePages = ['/', '/gare', '/gare/3', '/ticket-disconnessione', '/ticket-disconnessione/7', '/protesta', '/protesta/7', SITE_DISCORD_CALLBACK_PATH, '/assets/index.js'];
    expect(sitePages.filter(reachesWorker)).toEqual([]);
  });
});
