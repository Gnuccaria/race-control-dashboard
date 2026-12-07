// Test dell'hook Stop del typecheck: quando gira, cosa restituisce, e che non crei cicli infiniti
// (con stop_hook_active non blocca più). Il typecheck vero è sostituito da una funzione finta.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { decideStop, extractTypeErrors, isRelevantFile, STATE_FILE, typecheckFingerprint } from './typecheck-on-stop.mjs';

const root = mkdtempSync(join(tmpdir(), 'typecheck-hook-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
execFileSync('git', ['-C', root, 'init', '-q']);
writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
writeFileSync(join(root, '.gitignore'), 'node_modules\n');
// Dipendenze «installate» nella radice e in server/: senza, l'hook non lancia il typecheck (vedi il blocco apposito).
const fakePackages = [join(root, 'node_modules', 'pacchetto'), join(root, 'server', 'node_modules', 'pacchetto')];
const installFakeDependencies = () => fakePackages.forEach((dir) => mkdirSync(dir, { recursive: true }));
installFakeDependencies();

const TSC_FAILURE = "src/a.ts(3,9): error TS2322: Type 'string' is not assignable to type 'number'.\nserver/src/app.ts(10,1): error TS2304: Cannot find name 'x'.\n";
const fakeTypecheck = (ok) => {
  const typecheck = () => {
    typecheck.calls++;
    return { ok, output: ok ? '' : TSC_FAILURE, seconds: 8.2 };
  };
  typecheck.calls = 0;
  return typecheck;
};

describe('file che contano per i tipi', () => {
  it.each([
    ['src/a.ts', true],
    ['site/src/Pagina.tsx', true],
    ['tsconfig.app.json', true],
    ['server/tsconfig.json', true],
    ['package.json', true],
    ['server/package-lock.json', true],
    ['README.md', false],
    ['server/migrations/0036_x.sql', false],
    ['.claude/hooks/x.mjs', false],
  ])('%s → %s', (path, expected) => {
    expect(isRelevantFile(path)).toBe(expected);
  });
});

describe('errori di tsc', () => {
  it('riporta le righe d\'errore e le conta', () => {
    const { count, text } = extractTypeErrors(`> typecheck:all\n> tsc -b --noEmit\n\n${TSC_FAILURE}`);
    expect(count).toBe(2);
    expect(text).toBe(TSC_FAILURE.trim());
  });

  it('senza righe d\'errore riconoscibili riporta la fine dell\'output', () => {
    expect(extractTypeErrors('riga 1\nnpm ERR! missing script').text).toBe('riga 1\nnpm ERR! missing script');
  });
});

describe('decisione a fine lavoro', () => {
  beforeEach(() => rmSync(join(root, STATE_FILE), { force: true }));

  it('typecheck verde: nessun blocco e impronta salvata, così la volta dopo non gira', () => {
    const typecheck = fakeTypecheck(true);
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck })).toEqual({ exitCode: 0, stderr: '', stdout: '' });
    decideStop({ stopHookActive: false, projectDir: root, typecheck });
    expect(typecheck.calls).toBe(1);
  });

  it('gira di nuovo se un file .ts cambia, non se cambia un documento', () => {
    const typecheck = fakeTypecheck(true);
    decideStop({ stopHookActive: false, projectDir: root, typecheck });
    writeFileSync(join(root, 'nota.md'), 'testo');
    decideStop({ stopHookActive: false, projectDir: root, typecheck });
    expect(typecheck.calls).toBe(1);
    writeFileSync(join(root, 'b.ts'), 'export const b = 2;\n');
    decideStop({ stopHookActive: false, projectDir: root, typecheck });
    expect(typecheck.calls).toBe(2);
  });

  it('typecheck rosso al primo arresto: blocca con codice 2 e passa gli errori all\'agente', () => {
    const result = decideStop({ stopHookActive: false, projectDir: root, typecheck: fakeTypecheck(false) });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(/typecheck:all non è riuscito \(8\.2 s, 2 errori\)/);
    expect(result.stderr).toContain('src/a.ts(3,9): error TS2322');
  });

  it('con un solo errore dice «1 errore»', () => {
    const typecheck = () => ({ ok: false, output: "a.ts(1,1): error TS2304: Cannot find name 'x'.", seconds: 1 });
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck }).stderr).toMatch(/1 errore\)/);
  });

  it('typecheck ancora rosso con stop_hook_active: non blocca più (niente ciclo) e avvisa la persona', () => {
    const result = decideStop({ stopHookActive: true, projectDir: root, typecheck: fakeTypecheck(false) });
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout).systemMessage).toMatch(/ancora rossi/);
  });

  it('un typecheck rosso non salva l\'impronta: al prossimo arresto si rifà', () => {
    const failing = fakeTypecheck(false);
    decideStop({ stopHookActive: false, projectDir: root, typecheck: failing });
    decideStop({ stopHookActive: false, projectDir: root, typecheck: failing });
    expect(failing.calls).toBe(2);
  });

  it('senza git (impronta assente) il typecheck gira ogni volta', () => {
    const typecheck = fakeTypecheck(true);
    decideStop({ stopHookActive: false, projectDir: root, typecheck, fingerprint: () => null });
    decideStop({ stopHookActive: false, projectDir: root, typecheck, fingerprint: () => null });
    expect(typecheck.calls).toBe(2);
  });

  it('l\'impronta del progetto vero si calcola in poco tempo', () => {
    const started = performance.now();
    expect(typecheckFingerprint(join(import.meta.dirname, '..', '..'))).toMatch(/^[0-9a-f]{64}$/);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('dipendenze mancanti', () => {
  // Ogni caso parte senza memoria degli avvisi precedenti.
  beforeEach(() => rmSync(join(root, 'node_modules', '.cache'), { recursive: true, force: true }));
  afterAll(installFakeDependencies);

  it.each([
    ['radice', join(root, 'node_modules')],
    ['server/', join(root, 'server', 'node_modules')],
  ])('node_modules mancante in %s: niente typecheck (falsi errori), blocca e dice di installare', (label, dir) => {
    installFakeDependencies();
    rmSync(dir, { recursive: true, force: true });
    const typecheck = fakeTypecheck(false);
    const result = decideStop({ stopHookActive: false, projectDir: root, typecheck });
    expect(typecheck.calls).toBe(0);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`Dipendenze mancanti (${label})`);
    expect(result.stderr).toContain('npm ci --ignore-scripts');
    expect(result.stderr).toContain('--prefix server');
  });

  it('node_modules vuota conta come mancante', () => {
    installFakeDependencies();
    rmSync(join(root, 'server', 'node_modules'), { recursive: true, force: true });
    mkdirSync(join(root, 'server', 'node_modules'));
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck: fakeTypecheck(true) }).stderr).toContain('Dipendenze mancanti (server/)');
  });

  it('con stop_hook_active non blocca più e avvisa la persona', () => {
    rmSync(join(root, 'node_modules'), { recursive: true, force: true });
    rmSync(join(root, 'server', 'node_modules'), { recursive: true, force: true });
    const typecheck = fakeTypecheck(false);
    const result = decideStop({ stopHookActive: true, projectDir: root, typecheck });
    expect(typecheck.calls).toBe(0);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout).systemMessage).toMatch(/^Dipendenze mancanti \(radice, server\/\)/);
  });

  it('blocca una volta sola finché il codice non cambia (npm ci fallito, per esempio senza rete)', () => {
    rmSync(join(root, 'node_modules'), { recursive: true, force: true });
    const typecheck = fakeTypecheck(false);
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck }).exitCode).toBe(2);
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck })).toEqual({ exitCode: 0, stderr: '', stdout: '' });
    writeFileSync(join(root, 'c.ts'), 'export const c = 3;\n');
    expect(decideStop({ stopHookActive: false, projectDir: root, typecheck }).exitCode).toBe(2);
    expect(typecheck.calls).toBe(0);
  });
});
