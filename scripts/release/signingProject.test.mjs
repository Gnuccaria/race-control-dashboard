// Test del mini progetto della CLI di Tauri usato dal job di firma (.github/firma/).
// Il job di firma installa solo questa cartella: deve contenere la sola CLI di Tauri, alla stessa versione
// esatta dell'app, così la firma non dipende da nessun altro pacchetto e non resta indietro rispetto all'app.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SIGNING_DIR = join(ROOT, '.github', 'firma');
const CLI_PACKAGE = '@tauri-apps/cli';
const CLI_LOCK_KEY = `node_modules/${CLI_PACKAGE}`;
// Pacchetti nativi della CLI per ogni sistema (es. @tauri-apps/cli-win32-x64-msvc).
const NATIVE_CLI_LOCK_KEY = /^node_modules\/@tauri-apps\/cli-[a-z0-9-]+$/;

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const readSigningPackage = () => readJson(join(SIGNING_DIR, 'package.json'));
const readSigningLock = () => readJson(join(SIGNING_DIR, 'package-lock.json'));

/** Versione della CLI di Tauri davvero installata dall'app (quella risolta nel lockfile della radice). */
function appCliVersion() {
  const version = readJson(join(ROOT, 'package-lock.json')).packages[CLI_LOCK_KEY]?.version;
  if (!version) throw new Error(`${CLI_PACKAGE} non trovato nel package-lock.json della radice`);
  return version;
}

describe('mini progetto della CLI di Tauri per la firma', () => {
  it('package.json è privato e dichiara solo la CLI di Tauri, senza script', () => {
    const signingPackage = readSigningPackage();
    expect(signingPackage.private).toBe(true);
    expect(Object.keys(signingPackage.dependencies ?? {})).toEqual([CLI_PACKAGE]);
    expect(signingPackage.devDependencies).toBeUndefined();
    expect(signingPackage.optionalDependencies).toBeUndefined();
    expect(signingPackage.peerDependencies).toBeUndefined();
    expect(signingPackage.scripts).toBeUndefined();
  });

  it('la CLI è alla versione esatta usata dall\'app, senza intervalli', () => {
    const declared = readSigningPackage().dependencies?.[CLI_PACKAGE];
    expect(declared).toMatch(/^\d+\.\d+\.\d+$/);
    expect(declared).toBe(appCliVersion());
  });

  it('il lockfile rispecchia package.json', () => {
    const signingPackage = readSigningPackage();
    const lockRoot = readSigningLock().packages[''];
    expect(lockRoot.dependencies).toEqual(signingPackage.dependencies);
    expect(lockRoot.devDependencies).toBeUndefined();
    expect(lockRoot.optionalDependencies).toBeUndefined();
  });

  it('il lockfile contiene solo la CLI e i suoi pacchetti nativi, tutti alla stessa versione', () => {
    const version = appCliVersion();
    const entries = Object.entries(readSigningLock().packages).filter(([key]) => key !== '');
    expect(entries.map(([key]) => key)).toContain(CLI_LOCK_KEY);
    for (const [key, entry] of entries) {
      expect(key === CLI_LOCK_KEY || NATIVE_CLI_LOCK_KEY.test(key), `pacchetto inatteso: ${key}`).toBe(true);
      expect(entry.version, key).toBe(version);
    }
  });

  it('i pacchetti nativi sono esattamente quelli opzionali della CLI (si installa solo quello del sistema)', () => {
    const packages = readSigningLock().packages;
    const natives = Object.entries(packages).filter(([key]) => NATIVE_CLI_LOCK_KEY.test(key));
    const declaredNatives = packages[CLI_LOCK_KEY].optionalDependencies ?? {};
    expect(natives.map(([key]) => key.replace(/^node_modules\//, '')).sort()).toEqual(Object.keys(declaredNatives).sort());
    for (const [key, entry] of natives) {
      expect(entry.optional, key).toBe(true);
      expect(declaredNatives[key.replace(/^node_modules\//, '')], key).toBe(entry.version);
    }
  });

  it('ogni pacchetto viene dal registro npm con la stessa impronta del lockfile dell\'app', () => {
    const appPackages = readJson(join(ROOT, 'package-lock.json')).packages;
    const entries = Object.entries(readSigningLock().packages).filter(([key]) => key !== '');
    for (const [key, entry] of entries) {
      expect(entry.resolved, key).toMatch(/^https:\/\/registry\.npmjs\.org\/@tauri-apps\//);
      expect(entry.integrity, key).toMatch(/^sha512-/);
      expect(entry.integrity, key).toBe(appPackages[key]?.integrity);
    }
  });
});
