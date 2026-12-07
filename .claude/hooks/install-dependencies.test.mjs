// Test dell'hook SessionStart delle dipendenze: quando installa e quando no, cosa riporta, e che non blocchi mai la
// sessione. Lavora su cartelle temporanee; npm non parte mai (l'installazione è una funzione finta).
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { decideSessionStart, dependenciesMissing, installReason, NPM_CI_ARGS } from './install-dependencies.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'install-hook-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const LOCK_TIME = new Date('2026-12-01T10:00:00Z');

/** Una cartella del progetto: package-lock.json con data fissa e, a scelta, node_modules installata prima o dopo. */
function makeFolder(path, { installed, installedAt = new Date('2026-12-02T10:00:00Z') } = {}) {
  const dir = join(root, path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package-lock.json'), '{}');
  utimesSync(join(dir, 'package-lock.json'), LOCK_TIME, LOCK_TIME);
  if (installed) {
    mkdirSync(join(dir, 'node_modules', 'pacchetto'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', '.package-lock.json'), '{}');
    utimesSync(join(dir, 'node_modules', '.package-lock.json'), installedAt, installedAt);
  }
  return dir;
}

const fakeInstall = (result = { ok: true, output: '', seconds: 5.24 }) => {
  const install = (dir) => {
    install.dirs.push(dir);
    return result;
  };
  install.dirs = [];
  return install;
};

describe('quando installare', () => {
  it('node_modules mancante', () => {
    expect(installReason(makeFolder('.'))).toBe('node_modules mancante');
  });

  it('node_modules vuota', () => {
    const dir = makeFolder('.');
    mkdirSync(join(dir, 'node_modules'));
    expect(dependenciesMissing(dir)).toBe(true);
    expect(installReason(dir)).toBe('node_modules mancante');
  });

  it('node_modules con solo voci nascoste (la cache degli hook): nessun pacchetto', () => {
    const dir = makeFolder('.');
    mkdirSync(join(dir, 'node_modules', '.cache', 'claude-hooks'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', '.package-lock.json'), '{}');
    expect(dependenciesMissing(dir)).toBe(true);
    expect(installReason(dir)).toBe('node_modules mancante');
  });

  it('node_modules senza il lockfile che npm scrive a fine installazione', () => {
    const dir = makeFolder('.');
    mkdirSync(join(dir, 'node_modules', 'pacchetto'), { recursive: true });
    expect(dependenciesMissing(dir)).toBe(false);
    expect(installReason(dir)).toBe('installazione incompleta');
  });

  it('package-lock.json modificato dopo l\'ultima installazione', () => {
    expect(installReason(makeFolder('.', { installed: true, installedAt: new Date('2026-11-30T10:00:00Z') }))).toBe('package-lock.json cambiato');
  });

  it('installazione più recente del lock: nulla da fare', () => {
    expect(installReason(makeFolder('.', { installed: true }))).toBeNull();
  });

  it('stessa data del lock: nulla da fare', () => {
    expect(installReason(makeFolder('.', { installed: true, installedAt: LOCK_TIME }))).toBeNull();
  });
});

describe('decisione all\'avvio della sessione', () => {
  it('tutto aggiornato: npm non parte, una riga per cartella', () => {
    makeFolder('.', { installed: true });
    makeFolder('server', { installed: true });
    const install = fakeInstall();
    const { exitCode, stdout } = decideSessionStart({ projectDir: root, install });
    expect(install.dirs).toEqual([]);
    expect(exitCode).toBe(0);
    const output = JSON.parse(stdout);
    expect(output.systemMessage).toBe('Dipendenze radice: già aggiornate\nDipendenze server/: già aggiornate');
    expect(output.hookSpecificOutput).toEqual({ hookEventName: 'SessionStart', additionalContext: output.systemMessage });
  });

  it('installa solo nella cartella che ne ha bisogno', () => {
    makeFolder('.', { installed: true });
    const serverDir = makeFolder('server');
    const install = fakeInstall();
    const { stdout } = decideSessionStart({ projectDir: root, install });
    expect(install.dirs).toEqual([serverDir]);
    expect(JSON.parse(stdout).systemMessage).toBe('Dipendenze radice: già aggiornate\nDipendenze server/: installate (node_modules mancante, 5.2 s)');
  });

  it('errore di installazione: non blocca (codice 0), lo segnala e dice come installare a mano', () => {
    makeFolder('.');
    makeFolder('server', { installed: true });
    const install = fakeInstall({ ok: false, output: 'npm error code ENOTFOUND\nnpm error network request failed\n', seconds: 2 });
    const { exitCode, stdout } = decideSessionStart({ projectDir: root, install });
    expect(exitCode).toBe(0);
    const lines = JSON.parse(stdout).systemMessage.split('\n');
    expect(lines[0]).toBe('Dipendenze radice: ERRORE di npm ci (node_modules mancante): npm error code ENOTFOUND | npm error network request failed');
    expect(lines[1]).toBe('Dipendenze server/: già aggiornate');
    expect(lines[2]).toMatch(/^Installa a mano: npm ci --ignore-scripts .*--prefix server/);
  });

  it('errore senza messaggio', () => {
    makeFolder('.', { installed: true });
    makeFolder('server');
    const { stdout } = decideSessionStart({ projectDir: root, install: fakeInstall({ ok: false, output: '\n', seconds: 1 }) });
    expect(JSON.parse(stdout).systemMessage).toContain('Dipendenze server/: ERRORE di npm ci (node_modules mancante): nessun messaggio');
  });
});

describe('cartella senza package-lock.json', () => {
  it('npm non parte: errore chiaro e istruzioni per installare a mano', () => {
    makeFolder('.', { installed: true });
    mkdirSync(join(root, 'server'));
    const install = fakeInstall();
    const { exitCode, stdout } = decideSessionStart({ projectDir: root, install });
    expect(install.dirs).toEqual([]);
    expect(exitCode).toBe(0);
    const lines = JSON.parse(stdout).systemMessage.split('\n');
    expect(lines[1]).toBe(`Dipendenze server/: ERRORE, ${join(root, 'server')} senza package-lock.json (npm ci non lanciato)`);
    expect(lines[2]).toMatch(/^Installa a mano:/);
  });

  it('anche se manca la cartella stessa', () => {
    makeFolder('.', { installed: true });
    const install = fakeInstall();
    expect(JSON.parse(decideSessionStart({ projectDir: root, install }).stdout).systemMessage).toContain('senza package-lock.json');
    expect(install.dirs).toEqual([]);
  });
});

describe('comando di installazione', () => {
  it('npm ci con --ignore-scripts, come nella CI', () => {
    expect(NPM_CI_ARGS).toEqual(['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  });
});
