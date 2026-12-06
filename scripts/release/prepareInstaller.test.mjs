// Test della preparazione dell'installer nel job di compilazione (scripts/release/prepareInstaller.mjs): prende il
// -setup.exe prodotto da `tauri build` e lo copia con il nome usato da artifact, firma, release e latest.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { prepareInstaller, readProductName, tauriInstallerFileName } from './prepareInstaller.mjs';
import { installerFileName } from './signRelease.mjs';

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'prepareInstaller.mjs');
const PRODUCT_NAME = 'Race Control Dashboard';
const VERSION = '1.2.3';

const workDir = mkdtempSync(join(tmpdir(), 'prepara-installer-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

let caseCounter = 0;
/** Cartella di bundle finta, come quella che lascia `tauri build`, con i file indicati. */
function makeBundle(files) {
  caseCounter += 1;
  const caseDir = join(workDir, `caso-${caseCounter}`);
  const bundleDir = join(caseDir, 'nsis');
  mkdirSync(bundleDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(bundleDir, name), content);
  return { bundleDir, outputDir: join(caseDir, 'uscita') };
}

describe('nomi dell\'installer', () => {
  it('Tauri lo chiama con gli spazi del productName', () => {
    expect(tauriInstallerFileName(PRODUCT_NAME, VERSION)).toBe('Race Control Dashboard_1.2.3_x64-setup.exe');
  });

  it('il productName si legge da src-tauri/tauri.conf.json', () => {
    expect(readProductName()).toBe(PRODUCT_NAME);
  });

  it('rifiuta una versione non valida', () => {
    expect(() => tauriInstallerFileName(PRODUCT_NAME, '1.2')).toThrow(/versione non valida/i);
  });
});

describe('preparazione dell\'installer', () => {
  it('copia l\'installer della versione con il nome di installerFileName, contenuto identico', () => {
    const { bundleDir, outputDir } = makeBundle({ [tauriInstallerFileName(PRODUCT_NAME, VERSION)]: 'installer finto' });
    const preparedPath = prepareInstaller({ bundleDir, outputDir, productName: PRODUCT_NAME, version: VERSION });
    expect(preparedPath).toBe(join(outputDir, installerFileName(VERSION)));
    expect(readFileSync(preparedPath, 'utf8')).toBe('installer finto');
    expect(readdirSync(outputDir)).toEqual(['Race.Control.Dashboard_1.2.3_x64-setup.exe']);
  });

  it('ignora gli installer di altre versioni rimasti nella cartella', () => {
    const { bundleDir, outputDir } = makeBundle({
      [tauriInstallerFileName(PRODUCT_NAME, '1.2.2')]: 'vecchio',
      [tauriInstallerFileName(PRODUCT_NAME, VERSION)]: 'nuovo',
    });
    const preparedPath = prepareInstaller({ bundleDir, outputDir, productName: PRODUCT_NAME, version: VERSION });
    expect(readFileSync(preparedPath, 'utf8')).toBe('nuovo');
    expect(readdirSync(outputDir)).toEqual([installerFileName(VERSION)]);
  });

  it('si ferma se l\'installer della versione manca, e dice quale cercava', () => {
    const { bundleDir, outputDir } = makeBundle({ [tauriInstallerFileName(PRODUCT_NAME, '1.2.2')]: 'vecchio' });
    expect(() => prepareInstaller({ bundleDir, outputDir, productName: PRODUCT_NAME, version: VERSION }))
      .toThrow(/Race Control Dashboard_1\.2\.3_x64-setup\.exe/);
    expect(existsSync(outputDir)).toBe(false);
  });

  it('si ferma se la cartella di bundle non esiste', () => {
    expect(() => prepareInstaller({ bundleDir: join(workDir, 'assente'), outputDir: join(workDir, 'uscita-assente'), productName: PRODUCT_NAME, version: VERSION }))
      .toThrow(/non trovato/i);
  });

  it('si ferma se la cartella di uscita contiene già altri file', () => {
    const { bundleDir, outputDir } = makeBundle({ [tauriInstallerFileName(PRODUCT_NAME, VERSION)]: 'nuovo' });
    mkdirSync(outputDir);
    writeFileSync(join(outputDir, 'estraneo.exe'), 'x');
    expect(() => prepareInstaller({ bundleDir, outputDir, productName: PRODUCT_NAME, version: VERSION })).toThrow(/non è vuota/i);
  });
});

describe('script da riga di comando', () => {
  const run = (args) => spawnSync(process.execPath, [SCRIPT_PATH, ...args], { encoding: 'utf8' });

  it('con bundle e uscita indicati copia l\'installer ed esce con 0', () => {
    const { bundleDir, outputDir } = makeBundle({ [tauriInstallerFileName(PRODUCT_NAME, VERSION)]: 'installer finto' });
    const result = run(['--version', VERSION, '--bundle-dir', bundleDir, '--out', outputDir]);
    expect(result.status).toBe(0);
    expect(readFileSync(join(outputDir, installerFileName(VERSION)), 'utf8')).toBe('installer finto');
  });

  it('senza versione esce con errore', () => {
    const { bundleDir, outputDir } = makeBundle({});
    const result = run(['--bundle-dir', bundleDir, '--out', outputDir]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/versione non valida/i);
  });
});
