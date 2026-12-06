// Test del controllo iniziale del rilascio (scripts/release/checkReleaseRef.mjs): scelta dell'environment,
// tag uguale alla versione, commit contenuto in origin/main, riepilogo e output per GitHub Actions.
// I casi con git usano un repository temporaneo e lanciano lo script vero, come farà il workflow.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import {
  checkReleaseRef,
  chooseSigningEnvironment,
  formatOutputs,
  formatSummary,
  SIGNING_ENVIRONMENTS,
} from './checkReleaseRef.mjs';

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'checkReleaseRef.mjs');
const SHA = '0123456789abcdef0123456789abcdef01234567';
const onMain = () => true;
const offMain = () => false;

describe('scelta dell\'environment di firma', () => {
  it('un tag usa sempre firma-rilascio, anche avviato a mano', () => {
    expect(chooseSigningEnvironment({ eventName: 'push', refType: 'tag', refName: 'v1.2.3' })).toBe('firma-rilascio');
    expect(chooseSigningEnvironment({ eventName: 'workflow_dispatch', refType: 'tag', refName: 'v1.2.3' })).toBe('firma-rilascio');
  });

  it('un avvio a mano da main usa firma-rilascio', () => {
    expect(chooseSigningEnvironment({ eventName: 'workflow_dispatch', refType: 'branch', refName: 'main' })).toBe('firma-rilascio');
  });

  it('un avvio a mano da ogni altro branch si ferma e dice il branch', () => {
    for (const refName of ['claude/prova-123', 'main-vecchio', 'v1.2.3', '']) {
      const run = () => chooseSigningEnvironment({ eventName: 'workflow_dispatch', refType: 'branch', refName });
      expect(run).toThrow(/solo da main/);
      if (refName) expect(run).toThrow(refName);
    }
  });

  it('i nomi degli environment sono quelli configurati su GitHub', () => {
    expect(SIGNING_ENVIRONMENTS).toEqual({ release: 'firma-rilascio', test: 'firma-prova' });
  });

  it('rifiuta un evento che il workflow non prevede', () => {
    expect(() => chooseSigningEnvironment({ eventName: 'push', refType: 'branch', refName: 'main' })).toThrow(/evento inatteso/i);
    expect(() => chooseSigningEnvironment({ eventName: 'pull_request', refType: 'branch', refName: 'main' })).toThrow(/evento inatteso/i);
    expect(() => chooseSigningEnvironment({ eventName: 'workflow_dispatch', refType: '', refName: 'main' })).toThrow(/evento inatteso/i);
  });
});

describe('controllo di tag, versione e commit', () => {
  it('un tag uguale alla versione su un commit di main passa', () => {
    expect(checkReleaseRef({ eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: SHA, version: '1.2.3', isOnMain: onMain }))
      .toEqual({ environment: 'firma-rilascio', version: '1.2.3' });
  });

  it('un tag diverso dalla versione si ferma e dice le due versioni', () => {
    const run = () => checkReleaseRef({ eventName: 'push', refType: 'tag', refName: 'v1.2.0', sha: SHA, version: '1.0.1', isOnMain: onMain });
    expect(run).toThrow(/v1\.2\.0/);
    expect(run).toThrow(/1\.0\.1/);
  });

  it('un tag senza la v davanti si ferma', () => {
    const run = () => checkReleaseRef({ eventName: 'push', refType: 'tag', refName: '1.2.3', sha: SHA, version: '1.2.3', isOnMain: onMain });
    expect(run).toThrow(/non corrisponde/);
    expect(run).toThrow(/il tag atteso è v1\.2\.3/);
  });

  it('si ferma se il commit non è un hash completo', () => {
    for (const sha of [undefined, '', 'abc123', '--all', `${SHA}\nx`]) {
      expect(() => checkReleaseRef({ eventName: 'workflow_dispatch', refType: 'branch', refName: 'main', sha, version: '1.2.3', isOnMain: onMain }))
        .toThrow(/Commit non valido/);
    }
  });

  it('un tag su un commit fuori da main si ferma con il messaggio della spec', () => {
    expect(() => checkReleaseRef({ eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: SHA, version: '1.2.3', isOnMain: offMain }))
      .toThrow(`Il tag v1.2.3 punta al commit ${SHA} che non è su main: i rilasci si fanno solo da main aggiornato`);
  });

  it('un avvio a mano su un tag fa gli stessi controlli di un tag', () => {
    expect(() => checkReleaseRef({ eventName: 'workflow_dispatch', refType: 'tag', refName: 'v1.2.3', sha: SHA, version: '1.2.3', isOnMain: offMain }))
      .toThrow(/non è su main/);
    expect(() => checkReleaseRef({ eventName: 'workflow_dispatch', refType: 'tag', refName: 'v9.9.9', sha: SHA, version: '1.2.3', isOnMain: onMain }))
      .toThrow(/v9\.9\.9/);
  });

  it('un avvio a mano da main non controlla main e usa firma-rilascio; da un altro branch si ferma', () => {
    const neverCalled = () => {
      throw new Error('isOnMain non va chiamato per un branch');
    };
    expect(checkReleaseRef({ eventName: 'workflow_dispatch', refType: 'branch', refName: 'main', sha: SHA, version: '1.2.3', isOnMain: neverCalled }))
      .toEqual({ environment: 'firma-rilascio', version: '1.2.3' });
    expect(() => checkReleaseRef({ eventName: 'workflow_dispatch', refType: 'branch', refName: 'claude/x', sha: SHA, version: '1.2.3', isOnMain: neverCalled }))
      .toThrow(/solo da main/);
  });
});

describe('riepilogo e output', () => {
  const details = { eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: SHA, version: '1.2.3' };

  it('il riepilogo contiene evento, ref, commit, versione ed environment', () => {
    const summary = formatSummary({ ...details, environment: 'firma-rilascio' });
    for (const value of ['push', 'v1.2.3', SHA, '1.2.3', 'firma-rilascio']) expect(summary).toContain(value);
  });

  it('in caso di errore il riepilogo riporta il motivo del blocco', () => {
    const summary = formatSummary({ ...details, error: 'Il tag v1.2.3 punta al commit x che non è su main' });
    expect(summary).toContain('non è su main');
    expect(summary).toMatch(/\| Environment della firma \| — \|/);
  });

  it('il messaggio d\'errore nel riepilogo resta testo, anche con un nome di ref che contiene Markdown o HTML', () => {
    const summary = formatSummary({ ...details, error: 'Il tag x<a href="y">**z**</a>`w` non corrisponde' });
    const errorLine = summary.split('\n').find((line) => line.startsWith('**Esecuzione fermata:**'));
    expect(errorLine).toBe('**Esecuzione fermata:** `Il tag x<a href="y">**z**</a>\'w\' non corrisponde`');
  });

  it('una ref di tipo inatteso non viene chiamata branch', () => {
    expect(formatSummary({ ...details, refType: '', error: 'x' })).toMatch(/^\| Ref \|/m);
    expect(formatSummary({ ...details, refType: 'branch', environment: 'firma-prova' })).toMatch(/^\| Branch \|/m);
  });

  it('i valori non possono rompere la tabella del riepilogo', () => {
    const summary = formatSummary({ ...details, refType: 'branch', eventName: 'workflow_dispatch', refName: 'claude/a|b`c\nd', environment: 'firma-prova' });
    const refRow = summary.split('\n').find((line) => line.includes('claude/a'));
    expect(refRow).toBeDefined();
    expect(refRow).not.toContain('b`c');
    expect(refRow.replace(/\\\|/g, '').split('|').length).toBe(4);
    expect(summary).not.toMatch(/^d/m);
  });

  it('gli output sono environment e versione, una riga ciascuno', () => {
    expect(formatOutputs({ environment: 'firma-prova', version: '1.2.3' })).toBe('environment=firma-prova\nversion=1.2.3\n');
  });
});

describe('lo script nel workflow, su un repository git temporaneo', () => {
  const roots = [];
  const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();

  function createRepository({ withOriginMain = true, version = '1.2.3' } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'controllo-rilascio-'));
    roots.push(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'prova', version }));
    git(root, 'init', '-q', '-b', 'trunk');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'base');
    const mainSha = git(root, 'rev-parse', 'HEAD');
    if (withOriginMain) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'checkout', '-qb', 'laterale');
    writeFileSync(join(root, 'altro.txt'), 'fuori da main');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'fuori da main');
    const sideSha = git(root, 'rev-parse', 'HEAD');
    return { root, mainSha, sideSha };
  }

  function runScript(root, { eventName, refType, refName, sha }) {
    const summaryPath = join(root, 'riepilogo.md');
    const outputPath = join(root, 'output.txt');
    const result = spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_EVENT_NAME: eventName,
        GITHUB_REF_TYPE: refType,
        GITHUB_REF_NAME: refName,
        GITHUB_SHA: sha,
        GITHUB_STEP_SUMMARY: summaryPath,
        GITHUB_OUTPUT: outputPath,
      },
    });
    const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
    return { status: result.status, stderr: result.stderr, summary: read(summaryPath), output: read(outputPath) };
  }

  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  it('un tag su un commit di main passa e scrive riepilogo e output', () => {
    const { root, mainSha } = createRepository();
    const result = runScript(root, { eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: mainSha });
    expect(result.status).toBe(0);
    expect(result.output).toBe('environment=firma-rilascio\nversion=1.2.3\n');
    for (const value of ['push', 'v1.2.3', mainSha, '1.2.3', 'firma-rilascio']) expect(result.summary).toContain(value);
  });

  it('un tag su un commit fuori da main si ferma senza output', () => {
    const { root, sideSha } = createRepository();
    const result = runScript(root, { eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: sideSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Il tag v1.2.3 punta al commit ${sideSha} che non è su main: i rilasci si fanno solo da main aggiornato`);
    expect(result.summary).toContain('non è su main');
    expect(result.output).toBe('');
  });

  it('un tag diverso dalla versione si ferma senza output', () => {
    const { root, mainSha } = createRepository();
    const result = runScript(root, { eventName: 'push', refType: 'tag', refName: 'v2.0.0', sha: mainSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/v2\.0\.0/);
    expect(result.stderr).toMatch(/1\.2\.3/);
    expect(result.summary).toContain('non corrisponde');
    expect(result.summary).toMatch(/\| Environment della firma \| — \|/);
    expect(result.output).toBe('');
  });

  it('un avvio a mano su un tag fa i controlli di un tag e usa firma-rilascio', () => {
    const { root, mainSha, sideSha } = createRepository();
    const offMainRun = runScript(root, { eventName: 'workflow_dispatch', refType: 'tag', refName: 'v1.2.3', sha: sideSha });
    expect(offMainRun.status).toBe(1);
    expect(offMainRun.stderr).toContain('non è su main');
    expect(offMainRun.output).toBe('');
    rmSync(join(root, 'riepilogo.md'), { force: true });
    const onMainRun = runScript(root, { eventName: 'workflow_dispatch', refType: 'tag', refName: 'v1.2.3', sha: mainSha });
    expect(onMainRun.status).toBe(0);
    expect(onMainRun.output).toBe('environment=firma-rilascio\nversion=1.2.3\n');
  });

  it('un commit che non esiste si ferma e chiede il checkout completo', () => {
    const { root } = createRepository();
    const result = runScript(root, { eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: 'f'.repeat(40) });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/checkout completo/);
    expect(result.output).toBe('');
  });

  it('un evento inatteso si ferma e lo scrive nel riepilogo', () => {
    const { root, mainSha } = createRepository();
    const result = runScript(root, { eventName: 'push', refType: 'branch', refName: 'main', sha: mainSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/evento inatteso/i);
    expect(result.summary).toMatch(/evento inatteso/i);
    expect(result.output).toBe('');
  });

  it('una versione di package.json non valida si ferma', () => {
    const { root, mainSha } = createRepository({ version: '1.2' });
    const result = runScript(root, { eventName: 'workflow_dispatch', refType: 'branch', refName: 'main', sha: mainSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Versione di package\.json non valida/);
    expect(result.output).toBe('');
  });

  it('un avvio a mano da main sceglie firma-rilascio', () => {
    const { root, mainSha } = createRepository();
    const result = runScript(root, { eventName: 'workflow_dispatch', refType: 'branch', refName: 'main', sha: mainSha });
    expect(result.status).toBe(0);
    expect(result.output).toBe('environment=firma-rilascio\nversion=1.2.3\n');
    expect(result.summary).toContain('workflow_dispatch');
  });

  it('un avvio a mano da un altro branch si ferma prima di compilazione e firma, senza output', () => {
    const { root, sideSha } = createRepository();
    const result = runScript(root, { eventName: 'workflow_dispatch', refType: 'branch', refName: 'claude/prova', sha: sideSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/solo da main/);
    expect(result.summary).toContain('claude/prova');
    expect(result.summary).toMatch(/solo da main/);
    expect(result.summary).toMatch(/\| Environment della firma \| — \|/);
    expect(result.output).toBe('');
  });

  it('senza origin/main si ferma e chiede il checkout completo', () => {
    const { root, mainSha } = createRepository({ withOriginMain: false });
    const result = runScript(root, { eventName: 'push', refType: 'tag', refName: 'v1.2.3', sha: mainSha });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/origin\/main/);
    expect(result.stderr).toMatch(/checkout completo/);
    expect(result.output).toBe('');
  });
});
