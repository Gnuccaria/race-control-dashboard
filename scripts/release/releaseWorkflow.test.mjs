// Test della struttura del workflow «Installer desktop» (.github/workflows/desktop-release.yml): quattro job dopo la
// CI (controlli → compilazione → firma → pubblicazione), chiave di firma solo nel job di firma, scrittura solo nella
// pubblicazione, che parte solo per i tag. Leggono il testo diviso per job e per passo, senza parser YAML: per
// questo il primo test controlla che i job trovati siano esattamente quelli attesi, così un errore del divisore
// non fa passare gli altri a vuoto.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { installerFileName, RELEASE_NOTES } from './signRelease.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowText = readFileSync(join(ROOT, '.github', 'workflows', 'desktop-release.yml'), 'utf8');
const releaseConfig = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.release.conf.json'), 'utf8'));

const EXPECTED_JOBS = ['ci', 'controlli', 'compilazione', 'firma', 'pubblicazione'];
const PINNED_ACTION = (name) => new RegExp(`uses:\\s*${name.replace('/', '\\/')}@[0-9a-f]{40}\\b`);

/**
 * Riga senza commento: toglie solo le righe di solo commento. I commenti in fondo alla riga restano, perché un ` #`
 * può stare anche dentro una stringa di `run:` e troncarlo nasconderebbe ai test quello che segue.
 */
const stripComment = (line) => (/^\s*#/.test(line) ? '' : line);
/** Tutto il workflow senza le righe di commento, intestazione e job `ci` compresi. */
const workflowCode = workflowText.split('\n').map(stripComment).join('\n');

/** Job del workflow: nome → righe (senza commenti) e testo originale (con i commenti). */
function splitJobs(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  const jobs = new Map();
  let current;
  for (const line of lines.slice(start + 1)) {
    const header = /^ {2}([A-Za-z_][\w-]*):\s*(?:#.*)?$/.exec(line);
    if (header) {
      current = { raw: [], code: [] };
      jobs.set(header[1], current);
      continue;
    }
    if (/^\S/.test(line)) break;
    if (!current) continue;
    current.raw.push(line);
    current.code.push(stripComment(line));
  }
  return new Map([...jobs].map(([name, job]) => [name, { raw: job.raw.join('\n'), code: job.code.join('\n'), codeLines: job.code }]));
}

/** Passi di un job, nell'ordine: testo senza commenti di ciascuno. */
function splitSteps(job) {
  const steps = [];
  let inSteps = false;
  for (const line of job.codeLines) {
    if (/^ {4}steps:\s*$/.test(line)) {
      inSteps = true;
      continue;
    }
    if (inSteps && /^ {4}\S/.test(line)) inSteps = false;
    if (!inSteps) continue;
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length > 0) steps[steps.length - 1].push(line);
  }
  return steps.map((step) => step.join('\n'));
}

/** Valore di una chiave del job (4 spazi di rientro), per esempio `needs` o `if`. */
function jobKey(job, key) {
  const match = new RegExp(`^ {4}${key}:\\s*(.*)$`, 'm').exec(job.code);
  return match ? match[1].trim() : undefined;
}

function needsOf(job) {
  const value = jobKey(job, 'needs');
  if (!value) return [];
  return value.replace(/^\[|\]$/g, '').split(',').map((name) => name.trim()).filter(Boolean);
}

/** Indice del primo passo che soddisfa il controllo, -1 se nessuno. */
const stepIndex = (steps, pattern) => steps.findIndex((step) => pattern.test(step));

const jobs = splitJobs(workflowText);
// Un job mancante è vuoto invece di fermare la raccolta dei test: lo segnala il primo test, gli altri falliscono
// ciascuno per il proprio controllo.
const EMPTY_JOB = Object.freeze({ raw: '', code: '', codeLines: [] });
const job = (name) => jobs.get(name) ?? EMPTY_JOB;

describe('workflow Installer desktop: struttura', () => {
  it('ha esattamente i job ci, controlli, compilazione, firma e pubblicazione', () => {
    expect([...jobs.keys()]).toEqual(EXPECTED_JOBS);
  });

  it('i job si susseguono: CI, controlli, compilazione, firma, pubblicazione', () => {
    expect(needsOf(job('ci'))).toEqual([]);
    expect(needsOf(job('controlli'))).toEqual(['ci']);
    expect(needsOf(job('compilazione'))).toEqual(['controlli']);
    expect(needsOf(job('firma')).sort()).toEqual(['compilazione', 'controlli']);
    expect(needsOf(job('pubblicazione')).sort()).toEqual(['controlli', 'firma']);
  });

  it('la CI resta richiamata con forza_rust', () => {
    expect(job('ci').code).toMatch(/uses:\s*\.\/\.github\/workflows\/ci\.yml/);
    expect(job('ci').code).toMatch(/forza_rust:\s*true/);
  });

  it('non usa più tauri-action', () => {
    expect(workflowText).not.toMatch(/tauri-action/);
  });

  it('ogni azione esterna è fissata all\'hash del commit', () => {
    const uses = [...workflowText.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((match) => match[1]).filter((ref) => !ref.startsWith('./'));
    expect(uses.length).toBeGreaterThan(0);
    expect(uses.filter((ref) => !/@[0-9a-f]{40}$/.test(ref))).toEqual([]);
  });

  it('i permessi di partenza sono di sola lettura', () => {
    expect(workflowText).toMatch(/^permissions:\s*\n {2}contents: read\s*$/m);
  });
});

describe('workflow Installer desktop: environment e segreti', () => {
  it('solo il job di firma è collegato a un environment, quello scelto dai controlli', () => {
    const withEnvironment = [...jobs].filter(([, found]) => jobKey(found, 'environment') !== undefined).map(([name]) => name);
    expect(withEnvironment).toEqual(['firma']);
    expect(jobKey(job('firma'), 'environment')).toBe('${{ needs.controlli.outputs.environment }}');
  });

  it('i segreti di firma compaiono solo nel passo di firma, entrambi', () => {
    const signingSteps = splitSteps(job('firma'));
    const signIndex = stepIndex(signingSteps, /scripts\/release\/signRelease\.mjs/);
    expect(signIndex).toBeGreaterThanOrEqual(0);
    const signStep = signingSteps[signIndex];
    expect(signStep).toMatch(/TAURI_SIGNING_PRIVATE_KEY:\s*\$\{\{\s*secrets\.TAURI_SIGNING_PRIVATE_KEY\s*\}\}/);
    expect(signStep).toMatch(/TAURI_SIGNING_PRIVATE_KEY_PASSWORD:\s*\$\{\{\s*secrets\.TAURI_SIGNING_PRIVATE_KEY_PASSWORD\s*\}\}/);
    expect(signStep).toMatch(/TAURI_SIGNING_PUBLIC_KEY:\s*\$\{\{\s*vars\.TAURI_SIGNING_PUBLIC_KEY\s*\}\}/);

    // Fuori dal passo di firma nessun segreto in tutto il workflow: né nell'intestazione (env globale), né nel job
    // ci, né a livello del job di firma. Il token della pubblicazione è github.token.
    expect(workflowCode).toContain(signStep);
    const codeWithoutSignStep = workflowCode.replace(signStep, '');
    expect(codeWithoutSignStep).not.toMatch(/TAURI_SIGNING_PRIVATE_KEY/);
    expect(codeWithoutSignStep).not.toMatch(/\bsecrets\b/);
  });

  it('nessun job eredita i segreti del repository (secrets: inherit)', () => {
    expect(workflowCode).not.toMatch(/secrets:\s*inherit/);
  });

  it('il controllo dei segreti vede anche intestazione e job ci', () => {
    expect(workflowCode).toMatch(/^on:/m);
    expect(workflowCode).toContain(job('ci').code);
  });
});

describe('workflow Installer desktop: permessi', () => {
  it('contents: write solo nella pubblicazione, nessun altro permesso di scrittura altrove', () => {
    const withWrite = [...jobs].filter(([, found]) => /:\s*write\b/.test(found.code)).map(([name]) => name);
    expect(withWrite).toEqual(['pubblicazione']);
    expect(job('pubblicazione').code).toMatch(/^ {6}contents: write\s*$/m);
    expect(workflowText.replace(job('pubblicazione').raw, '')).not.toMatch(/:\s*write\b/);
  });
});

describe('workflow Installer desktop: controlli', () => {
  const steps = splitSteps(job('controlli'));

  it('fa il checkout completo (fetch-depth: 0) e lancia checkReleaseRef.mjs', () => {
    const checkoutIndex = stepIndex(steps, PINNED_ACTION('actions/checkout'));
    expect(checkoutIndex).toBeGreaterThanOrEqual(0);
    expect(steps[checkoutIndex]).toMatch(/fetch-depth:\s*0\s*$/m);
    expect(stepIndex(steps, /node scripts\/release\/checkReleaseRef\.mjs/)).toBeGreaterThan(checkoutIndex);
  });

  it('gira su Linux e passa environment e versione ai job successivi', () => {
    expect(jobKey(job('controlli'), 'runs-on')).toMatch(/^ubuntu-/);
    expect(job('controlli').code).toMatch(/^ {6}environment:\s*\$\{\{\s*steps\.\w+\.outputs\.environment\s*\}\}/m);
    expect(job('controlli').code).toMatch(/^ {6}version:\s*\$\{\{\s*steps\.\w+\.outputs\.version\s*\}\}/m);
  });
});

describe('workflow Installer desktop: compilazione', () => {
  const steps = splitSteps(job('compilazione'));
  const buildIndex = stepIndex(steps, /npm run tauri -- build --config src-tauri\/tauri\.release\.conf\.json/);

  it('gira su Windows senza environment né segreti', () => {
    expect(jobKey(job('compilazione'), 'runs-on')).toBe('windows-latest');
    expect(jobKey(job('compilazione'), 'environment')).toBeUndefined();
    expect(job('compilazione').code).not.toMatch(/secrets\./);
  });

  it('prepara l\'ambiente come oggi: checkout, setup-node con Node 22 e rust-toolchain, fissati all\'hash', () => {
    const checkoutIndex = stepIndex(steps, PINNED_ACTION('actions/checkout'));
    const nodeIndex = stepIndex(steps, PINNED_ACTION('actions/setup-node'));
    const rustIndex = stepIndex(steps, PINNED_ACTION('dtolnay/rust-toolchain'));
    expect(checkoutIndex).toBeGreaterThanOrEqual(0);
    expect(nodeIndex).toBeGreaterThan(checkoutIndex);
    expect(rustIndex).toBeGreaterThan(checkoutIndex);
    expect(steps[nodeIndex]).toMatch(/node-version:\s*22\s*$/m);
    expect(steps[rustIndex]).toMatch(/toolchain:\s*stable\s*$/m);
    const npmCiIndex = stepIndex(steps, /npm ci --ignore-scripts/);
    expect(npmCiIndex).toBeGreaterThan(Math.max(nodeIndex, rustIndex));
    expect(buildIndex).toBeGreaterThan(npmCiIndex);
  });

  it('compila senza chiave con VITE_CREW_API_URL dalla variabile di repository', () => {
    expect(buildIndex).toBeGreaterThanOrEqual(0);
    expect(steps[buildIndex]).toMatch(/^\s+VITE_CREW_API_URL: \$\{\{ vars\.VITE_CREW_API_URL \}\}\s*$/m);
    expect(steps[buildIndex]).not.toMatch(/TAURI_SIGNING/);
  });

  it('prepara l\'installer con prepareInstaller.mjs e lo salva come artifact per 7 giorni', () => {
    const prepareIndex = stepIndex(steps, /node scripts\/release\/prepareInstaller\.mjs/);
    expect(prepareIndex).toBeGreaterThan(buildIndex);
    expect(steps[prepareIndex]).toMatch(/--version/);
    const uploadIndex = stepIndex(steps, PINNED_ACTION('actions/upload-artifact'));
    expect(uploadIndex).toBeGreaterThan(prepareIndex);
    expect(steps[uploadIndex]).toMatch(/retention-days:\s*7\s*$/m);
    expect(steps[uploadIndex]).toMatch(/if-no-files-found:\s*error\s*$/m);
  });
});

describe('workflow Installer desktop: firma', () => {
  const steps = splitSteps(job('firma'));
  const signIndex = stepIndex(steps, /node scripts\/release\/signRelease\.mjs/);

  it('gira su Linux', () => {
    expect(jobKey(job('firma'), 'runs-on')).toMatch(/^ubuntu-/);
  });

  it('installa solo il mini progetto della CLI di Tauri, senza script', () => {
    const npmCiSteps = steps.filter((step) => /\bnpm\s+ci\b/.test(step));
    expect(npmCiSteps).toHaveLength(1);
    expect(npmCiSteps[0]).toMatch(/npm ci --ignore-scripts --prefix \.github\/firma\b/);
    expect(job('firma').code).not.toMatch(/npm (run|install|i)\b/);
  });

  it('non passa mai --cli allo script di firma', () => {
    expect(job('firma').raw).not.toMatch(/--cli\b/);
  });

  it('firma con versione ed environment dei controlli, e carica i file solo dopo la firma riuscita', () => {
    expect(signIndex).toBeGreaterThanOrEqual(0);
    expect(steps[signIndex]).toMatch(/--installer\s/);
    expect(steps[signIndex]).toMatch(/--version\s/);
    expect(steps[signIndex]).toMatch(/--environment\s/);
    const downloadIndex = stepIndex(steps, PINNED_ACTION('actions/download-artifact'));
    expect(downloadIndex).toBeGreaterThanOrEqual(0);
    expect(downloadIndex).toBeLessThan(signIndex);
    const uploadIndex = stepIndex(steps, PINNED_ACTION('actions/upload-artifact'));
    expect(uploadIndex).toBeGreaterThan(signIndex);
    // Nessun passo che giri anche dopo un errore: se il controllo della firma fallisce, non si carica nulla.
    expect(job('firma').code).not.toMatch(/always\(\)|failure\(\)|continue-on-error/);
  });
});

describe('workflow Installer desktop: pubblicazione', () => {
  const publishJob = job('pubblicazione');

  it('parte solo per il push di un tag (non per un avvio a mano, nemmeno da un tag), senza environment', () => {
    expect(jobKey(publishJob, 'if')).toBe("github.event_name == 'push' && github.ref_type == 'tag'");
    expect(jobKey(publishJob, 'environment')).toBeUndefined();
  });

  it('crea la release solo su un tag che esiste già, con titolo e testo di oggi', () => {
    expect(publishJob.code).toMatch(/gh release create\b/);
    expect(publishJob.code).toMatch(/--verify-tag\b/);
    expect(publishJob.raw).toContain('Race Control Dashboard v');
    expect(publishJob.raw).toContain(RELEASE_NOTES);
  });

  it('non compila e non firma', () => {
    expect(publishJob.code).not.toMatch(/npm\s+(ci|run|install)\b|signRelease|tauri/);
  });
});

describe('workflow Installer desktop: nome dell\'installer', () => {
  it('ogni nome scritto nel workflow è quello di installerFileName', () => {
    const names = [...workflowText.matchAll(/Race[^"'\s/]*setup\.exe/g)].map((match) => match[0]);
    // Firma e pubblicazione: almeno due, altrimenti il test passerebbe a vuoto.
    expect(names.length).toBeGreaterThanOrEqual(2);
    for (const name of names) expect(name.replace('${VERSION}', '9.8.7')).toBe(installerFileName('9.8.7'));
  });
});

describe('configurazione della compilazione di rilascio', () => {
  it('compila solo l\'installer NSIS, senza firmare (nessun createUpdaterArtifacts)', () => {
    expect(releaseConfig.bundle).toEqual({ targets: ['nsis'] });
    expect(JSON.stringify(releaseConfig)).not.toContain('createUpdaterArtifacts');
  });
});
