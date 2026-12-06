// Test della firma dell'installer, del controllo della firma e di latest.json (scripts/release/signRelease.mjs).
// Le chiavi sono usa e getta: generate qui con la CLI di Tauri della radice (stessa versione del mini progetto di
// firma, e la CI la installa già) in una cartella temporanea cancellata alla fine, anche se un test fallisce.
// Il file della chiave non ha l'estensione .key e il suo contenuto non viene mai stampato.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildLatestJson,
  choosePublicKey,
  DEFAULT_TAURI_CLI,
  installerFileName,
  RELEASE_NOTES,
  signInstaller,
  verifySignature,
} from './signRelease.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT_PATH = join(ROOT, 'scripts', 'release', 'signRelease.mjs');
// Script della CLI lanciato con node, così funziona uguale su Linux e su Windows (niente .cmd).
const TAURI_CLI = join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const VERSION = '1.2.3';
const CONFIG_PUBLIC_KEY = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).plugins.updater.pubkey;

const workDir = mkdtempSync(join(tmpdir(), 'firma-rilascio-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

/** Coppia di chiavi usa e getta: la privata resta in memoria per l'ambiente della CLI, mai stampata. */
function generateKeyPair(name) {
  const password = randomBytes(16).toString('hex');
  const keyPath = join(workDir, name);
  const result = spawnSync(process.execPath, [TAURI_CLI, 'signer', 'generate', '--ci', '-p', password, '-w', keyPath], { stdio: 'ignore' });
  if (result.status !== 0) throw new Error(`tauri signer generate non riuscito (stato ${result.status})`);
  return {
    privateKey: readFileSync(keyPath, 'utf8').trim(),
    password,
    publicKey: readFileSync(`${keyPath}.pub`, 'utf8').trim(),
  };
}

const signingEnv = (keys) => ({
  ...process.env,
  TAURI_SIGNING_PRIVATE_KEY: keys.privateKey,
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: keys.password,
});

/** Riscrive una riga del .sig (minisign in base64) e lo ricodifica. */
function editSignatureLines(signature, edit) {
  const lines = Buffer.from(signature, 'base64').toString('utf8').split('\n');
  edit(lines);
  return Buffer.from(lines.join('\n')).toString('base64');
}

/** Riscrive i byte della seconda riga (algoritmo, numero della chiave, firma). */
function editSignatureBytes(signature, edit) {
  return editSignatureLines(signature, (lines) => {
    const bytes = Buffer.from(lines[1], 'base64');
    edit(bytes);
    lines[1] = bytes.toString('base64');
  });
}

let keys;
let otherKeys;
let installerPath;
let signature;

beforeAll(() => {
  keys = generateKeyPair('chiave-prova');
  otherKeys = generateKeyPair('altra-chiave-prova');
  installerPath = join(workDir, installerFileName(VERSION));
  writeFileSync(installerPath, randomBytes(4096));
  signature = signInstaller({ file: installerPath, version: VERSION, cliPath: TAURI_CLI, env: signingEnv(keys) });
});

describe('nome dell\'installer', () => {
  it('è quello della v1.0.1, con i punti al posto degli spazi', () => {
    expect(installerFileName('1.0.1')).toBe('Race.Control.Dashboard_1.0.1_x64-setup.exe');
    expect(installerFileName(VERSION)).toBe('Race.Control.Dashboard_1.2.3_x64-setup.exe');
  });

  it('rifiuta una versione non valida', () => {
    expect(() => installerFileName('1.2')).toThrow(/versione/i);
    expect(() => installerFileName('../1.2.3')).toThrow(/versione/i);
  });
});

describe('firma con la CLI di Tauri', () => {
  it('la CLI predefinita è quella del mini progetto di firma', () => {
    expect(DEFAULT_TAURI_CLI.split(/[\\/]/).slice(-6)).toEqual(['.github', 'firma', 'node_modules', '@tauri-apps', 'cli', 'tauri.js']);
  });

  it('scrive il .sig accanto all\'installer e lo restituisce', () => {
    expect(existsSync(`${installerPath}.sig`)).toBe(true);
    expect(signature).toBe(readFileSync(`${installerPath}.sig`, 'utf8').trim());
  });

  it('usa l\'algoritmo ED e lega la firma alla versione nel commento firmato, come la v1.0.1', () => {
    const lines = Buffer.from(signature, 'base64').toString('utf8').split('\n');
    expect(Buffer.from(lines[1], 'base64').subarray(0, 2).toString('latin1')).toBe('ED');
    expect(lines[2]).toMatch(/^trusted comment: .*\tversion:1\.2\.3$/);
  });

  it('chiave e password passano solo dall\'ambiente, mai negli argomenti', () => {
    const calls = [];
    const fakeSpawn = (command, args, options) => {
      calls.push({ command, args, options });
      writeFileSync(`${args.at(-1)}.sig`, 'firma-finta\n');
      return { status: 0 };
    };
    const env = { TAURI_SIGNING_PRIVATE_KEY: 'segreto-chiave', TAURI_SIGNING_PRIVATE_KEY_PASSWORD: 'segreto-password' };
    const file = join(workDir, 'finto.exe');
    writeFileSync(file, 'x');
    signInstaller({ file, version: VERSION, cliPath: '/percorso/tauri.js', env, spawn: fakeSpawn });
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe(process.execPath);
    expect(calls[0].args).toEqual(['/percorso/tauri.js', 'signer', 'sign', '--app-version', VERSION, file]);
    expect(calls[0].args.join(' ')).not.toMatch(/segreto/);
    expect(calls[0].options.env).toBe(env);
  });

  it('si ferma prima della CLI se manca la chiave nell\'ambiente', () => {
    const fakeSpawn = () => { throw new Error('non doveva partire'); };
    expect(() => signInstaller({ file: installerPath, version: VERSION, cliPath: TAURI_CLI, env: {}, spawn: fakeSpawn }))
      .toThrow(/TAURI_SIGNING_PRIVATE_KEY/);
  });

  it('fallisce se la CLI non firma (password sbagliata)', () => {
    const file = join(workDir, 'password-sbagliata.exe');
    writeFileSync(file, 'x');
    const env = { ...signingEnv(keys), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: 'sbagliata' };
    expect(() => signInstaller({ file, version: VERSION, cliPath: TAURI_CLI, env })).toThrow(/firma/i);
    expect(existsSync(`${file}.sig`)).toBe(false);
  });
});

describe('controllo della firma', () => {
  const verify = (overrides = {}) => verifySignature({
    file: installerPath,
    signature,
    publicKey: keys.publicKey,
    expectedVersion: VERSION,
    ...overrides,
  });

  it('accetta la firma fatta dalla CLI con la chiave giusta', () => {
    expect(verify()).toEqual({ trustedComment: expect.stringMatching(/\tversion:1\.2\.3$/) });
  });

  it('rifiuta la firma con un\'altra chiave pubblica', () => {
    expect(() => verify({ publicKey: otherKeys.publicKey })).toThrow(/chiave/i);
  });

  it('rifiuta la firma di un altro installer, anche con lo stesso numero di chiave', () => {
    const otherFile = join(workDir, 'altro.exe');
    writeFileSync(otherFile, randomBytes(64));
    const otherSignature = signInstaller({ file: otherFile, version: VERSION, cliPath: TAURI_CLI, env: signingEnv(keys) });
    expect(() => verify({ signature: otherSignature })).toThrow(/firma/i);
  });

  it('rifiuta un file modificato dopo la firma', () => {
    const tampered = join(workDir, 'modificato.exe');
    copyFileSync(installerPath, tampered);
    writeFileSync(tampered, 'x', { flag: 'a' });
    expect(() => verify({ file: tampered })).toThrow(/firma/i);
  });

  it('rifiuta un commento firmato alterato', () => {
    const altered = editSignatureLines(signature, (lines) => { lines[2] = lines[2].replace('version:1.2.3', 'version:9.9.9'); });
    expect(() => verify({ signature: altered, expectedVersion: '9.9.9' })).toThrow(/commento/i);
  });

  it('rifiuta una firma per un\'altra versione', () => {
    expect(() => verify({ expectedVersion: '1.2.4' })).toThrow(/versione/i);
  });

  it('accetta solo l\'algoritmo ED: rifiuta Ed e qualsiasi altro', () => {
    for (const algorithm of ['Ed', 'ed', 'EE', '\0\0']) {
      const altered = editSignatureBytes(signature, (bytes) => bytes.write(algorithm, 0, 'latin1'));
      expect(() => verify({ signature: altered }), algorithm).toThrow(/algoritmo/i);
    }
  });

  it('rifiuta una firma con un numero di chiave diverso da quello della chiave pubblica', () => {
    const altered = editSignatureBytes(signature, (bytes) => { bytes[2] ^= 0xff; });
    expect(() => verify({ signature: altered })).toThrow(/chiave/i);
  });

  it('rifiuta una firma malformata', () => {
    expect(() => verify({ signature: '' })).toThrow(/firma/i);
    expect(() => verify({ signature: Buffer.from('untrusted comment: x\nabc\n').toString('base64') })).toThrow(/firma/i);
    const short = editSignatureLines(signature, (lines) => { lines[1] = lines[1].slice(0, 20); });
    expect(() => verify({ signature: short })).toThrow(/firma/i);
    const extra = editSignatureLines(signature, (lines) => { lines.push('riga in più'); });
    expect(() => verify({ signature: extra })).toThrow(/firma/i);
  });

  it('rifiuta una chiave pubblica malformata', () => {
    expect(() => verify({ publicKey: 'non-una-chiave' })).toThrow(/chiave pubblica/i);
  });
});

describe('scelta della chiave pubblica per il controllo', () => {
  it('firma-rilascio usa sempre quella delle app (tauri.conf.json)', () => {
    expect(choosePublicKey({ environment: 'firma-rilascio', configPublicKey: CONFIG_PUBLIC_KEY })).toBe(CONFIG_PUBLIC_KEY);
    expect(choosePublicKey({ environment: 'firma-rilascio', configPublicKey: CONFIG_PUBLIC_KEY, envPublicKey: CONFIG_PUBLIC_KEY }))
      .toBe(CONFIG_PUBLIC_KEY);
  });

  it('firma-rilascio si ferma se una chiave pubblica diversa arriva dall\'ambiente', () => {
    expect(() => choosePublicKey({ environment: 'firma-rilascio', configPublicKey: CONFIG_PUBLIC_KEY, envPublicKey: keys.publicKey }))
      .toThrow(/TAURI_SIGNING_PUBLIC_KEY/);
  });

  it('firma-prova usa la chiave pubblica di prova dell\'environment, obbligatoria', () => {
    expect(choosePublicKey({ environment: 'firma-prova', configPublicKey: CONFIG_PUBLIC_KEY, envPublicKey: keys.publicKey }))
      .toBe(keys.publicKey);
    expect(() => choosePublicKey({ environment: 'firma-prova', configPublicKey: CONFIG_PUBLIC_KEY })).toThrow(/TAURI_SIGNING_PUBLIC_KEY/);
  });

  it('rifiuta un environment sconosciuto', () => {
    expect(() => choosePublicKey({ environment: 'produzione', configPublicKey: CONFIG_PUBLIC_KEY })).toThrow(/environment/i);
  });
});

describe('latest.json', () => {
  it('ha la stessa struttura di quello della v1.0.1', () => {
    const url = 'https://github.com/Gnuccaria/race-control-dashboard/releases/download/v1.2.3/Race.Control.Dashboard_1.2.3_x64-setup.exe';
    expect(buildLatestJson({ version: VERSION, signature: 'FIRMA', pubDate: new Date('2026-12-06T10:00:00.000Z') })).toEqual({
      version: VERSION,
      notes: 'Scarica l’installer per Windows qui sotto. Chi ha già l’app la riceve in automatico al prossimo avvio.',
      pub_date: '2026-12-06T10:00:00.000Z',
      platforms: {
        'windows-x86_64': { signature: 'FIRMA', url },
        'windows-x86_64-nsis': { signature: 'FIRMA', url },
      },
    });
    expect(RELEASE_NOTES).toBe('Scarica l’installer per Windows qui sotto. Chi ha già l’app la riceve in automatico al prossimo avvio.');
  });
});

describe('script a riga di comando', () => {
  const runScript = (args, env) => spawnSync(process.execPath, [SCRIPT_PATH, ...args], { cwd: ROOT, env, encoding: 'utf8' });

  it('firma, controlla e scrive latest.json accanto all\'installer', () => {
    const dir = mkdtempSync(join(workDir, 'script-'));
    const file = join(dir, installerFileName(VERSION));
    writeFileSync(file, randomBytes(256));
    const env = { ...signingEnv(keys), TAURI_SIGNING_PUBLIC_KEY: keys.publicKey };
    const result = runScript(['--installer', file, '--version', VERSION, '--environment', 'firma-prova', '--cli', TAURI_CLI], env);
    expect(result.status, result.stderr).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain(keys.privateKey);
    expect(`${result.stdout}${result.stderr}`).not.toContain(keys.password);
    const written = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    const sig = readFileSync(`${file}.sig`, 'utf8').trim();
    expect(written.version).toBe(VERSION);
    expect(written.platforms['windows-x86_64'].signature).toBe(sig);
    expect(() => verifySignature({ file, signature: sig, publicKey: keys.publicKey, expectedVersion: VERSION })).not.toThrow();
  });

  it('con firma-rilascio controlla con la chiave delle app: una chiave diversa ferma tutto, senza latest.json', () => {
    const dir = mkdtempSync(join(workDir, 'script-'));
    const file = join(dir, installerFileName(VERSION));
    writeFileSync(file, randomBytes(256));
    const env = { ...signingEnv(keys) };
    delete env.TAURI_SIGNING_PUBLIC_KEY;
    const result = runScript(['--installer', file, '--version', VERSION, '--environment', 'firma-rilascio', '--cli', TAURI_CLI], env);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/chiave/i);
    expect(existsSync(join(dir, 'latest.json'))).toBe(false);
    expect(existsSync(`${file}.sig`)).toBe(false);
  });

  it('rifiuta un installer con un nome diverso da quello atteso per la versione', () => {
    const dir = mkdtempSync(join(workDir, 'script-'));
    const file = join(dir, installerFileName('1.0.0'));
    writeFileSync(file, 'x');
    const env = { ...signingEnv(keys), TAURI_SIGNING_PUBLIC_KEY: keys.publicKey };
    const result = runScript(['--installer', file, '--version', VERSION, '--environment', 'firma-prova', '--cli', TAURI_CLI], env);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/nome/i);
    expect(existsSync(`${file}.sig`)).toBe(false);
  });
});
