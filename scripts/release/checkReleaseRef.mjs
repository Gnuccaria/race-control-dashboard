// Pensato per il primo job del workflow «Installer desktop» (.github/workflows/desktop-release.yml), a cui si
// collega con il passaggio ai job separati: controlla da dove parte l'esecuzione prima di compilare e firmare,
// e sceglie l'environment del job di firma.
// - Con un tag (anche avviato a mano): il tag deve essere `v` + la versione di package.json e il suo commit deve
//   essere contenuto in origin/main (serve il checkout completo). Altrimenti l'esecuzione si ferma qui.
// - Con un avvio a mano da un branch: solo `main`, con firma-rilascio. Da ogni altro branch l'esecuzione si ferma
//   qui, prima di compilazione e firma: l'environment di prova non esiste più, e un job che nominasse un
//   environment assente lo farebbe ricreare da GitHub, vuoto e senza approvazione.
// Scrive evento, ref, commit, versione ed environment nel riepilogo dell'esecuzione, che Niko legge prima di
// approvare la firma, e restituisce environment e versione come output del passo.
// Si lancia dalla radice del repository: `node scripts/release/checkReleaseRef.mjs`. Test: checkReleaseRef.test.mjs.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Environment delle chiavi di firma. Su GitHub esiste solo firma-rilascio (Settings → Environments); `test` resta
 * per i test di signRelease.mjs, che controllano la firma con una chiave generata dentro il test.
 */
export const SIGNING_ENVIRONMENTS = Object.freeze({ release: 'firma-rilascio', test: 'firma-prova' });

const MAIN_REF = 'origin/main';
/** Hash completo di un commit (SHA-1 o SHA-256), come lo imposta GitHub in GITHUB_SHA. */
const COMMIT_SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function unexpectedEvent(eventName, refType) {
  return new Error(`Evento inatteso (${eventName || 'nessuno'}, ref di tipo ${refType || 'nessuno'}): il rilascio parte solo da un tag v* o da un avvio a mano.`);
}

/** Environment del job di firma: sempre firma-rilascio, per un tag o per un avvio a mano da main; altri branch si fermano. */
export function chooseSigningEnvironment({ eventName, refType, refName }) {
  if (refType === 'tag' && (eventName === 'push' || eventName === 'workflow_dispatch')) return SIGNING_ENVIRONMENTS.release;
  if (refType === 'branch' && eventName === 'workflow_dispatch') {
    if (refName === 'main') return SIGNING_ENVIRONMENTS.release;
    throw new Error(`L'avvio a mano è previsto solo da main (branch ${refName || 'nessuno'}): da un altro branch non si compila né si firma.`);
  }
  throw unexpectedEvent(eventName, refType);
}

/**
 * Controlla la ref dell'esecuzione. `isOnMain(sha)` si chiama solo per i tag.
 * Restituisce environment e versione, o lancia un errore con il motivo del blocco.
 */
export function checkReleaseRef({ eventName, refType, refName, sha, version, isOnMain }) {
  const environment = chooseSigningEnvironment({ eventName, refType, refName });
  if (!COMMIT_SHA_PATTERN.test(sha ?? '')) throw new Error(`Commit non valido: ${JSON.stringify(sha ?? null)}.`);
  if (refType === 'tag') {
    const expectedTag = `v${version}`;
    if (refName !== expectedTag) {
      throw new Error(`Il tag ${refName} non corrisponde alla versione di package.json (${version}): il tag atteso è ${expectedTag}.`);
    }
    if (!isOnMain(sha)) {
      throw new Error(`Il tag ${refName} punta al commit ${sha} che non è su main: i rilasci si fanno solo da main aggiornato.`);
    }
  }
  return { environment, version };
}

/** Vero se il commit è contenuto in origin/main; errore se git non sa rispondere (per esempio origin/main assente). */
export function isCommitOnMain(sha, cwd) {
  const result = spawnSync('git', ['merge-base', '--is-ancestor', sha, MAIN_REF], { cwd, encoding: 'utf8' });
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  const detail = (result.stderr || result.error?.message || '').trim();
  throw new Error(`Impossibile controllare se il commit ${sha} è su main: ${MAIN_REF} non è disponibile o il commit non esiste. Serve il checkout completo (fetch-depth: 0). ${detail}`.trim());
}

/**
 * Testo esterno (nomi di ref, messaggi che li contengono) reso innocuo nel Markdown del riepilogo: dentro un
 * blocco di codice inline, senza a capo, backtick né `|` che spezzi una riga della tabella.
 */
function inlineCode(value) {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/`/g, "'").replace(/\|/g, '\\|');
  return text ? `\`${text}\`` : '—';
}

const REF_LABELS = Object.freeze({ tag: 'Tag', branch: 'Branch' });

/** Riepilogo dell'esecuzione (GITHUB_STEP_SUMMARY), in Markdown. */
export function formatSummary({ eventName, refType, refName, sha, version, environment, error }) {
  const rows = [
    ['Evento', eventName],
    [REF_LABELS[refType] ?? 'Ref', refName],
    ['Commit', sha],
    ['Versione di package.json', version],
    ['Environment della firma', environment],
  ];
  const lines = [
    '## Controllo del rilascio',
    '',
    '| Dato | Valore |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${label} | ${inlineCode(value)} |`),
    '',
  ];
  if (error) lines.push(`**Esecuzione fermata:** ${inlineCode(error)}`, '');
  return `${lines.join('\n')}\n`;
}

/** Output del passo (GITHUB_OUTPUT): una riga `nome=valore` ciascuno. */
export function formatOutputs({ environment, version }) {
  return `environment=${environment}\nversion=${version}\n`;
}

function readPackageVersion(cwd) {
  const { version } = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'));
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Versione di package.json non valida: ${JSON.stringify(version)}.`);
  }
  return version;
}

function main() {
  const cwd = process.cwd();
  const { GITHUB_EVENT_NAME: eventName, GITHUB_REF_TYPE: refType, GITHUB_REF_NAME: refName, GITHUB_SHA: sha } = process.env;
  const details = { eventName, refType, refName, sha, version: undefined };
  const writeSummary = (extra) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatSummary({ ...details, ...extra }));
  };
  try {
    details.version = readPackageVersion(cwd);
    const result = checkReleaseRef({ ...details, isOnMain: (commit) => isCommitOnMain(commit, cwd) });
    // Prima gli output e poi il riepilogo: se la scrittura degli output fallisce, il riepilogo mostra solo l'errore.
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, formatOutputs(result));
    else if (process.env.GITHUB_ACTIONS === 'true') throw new Error('GITHUB_OUTPUT mancante: il job di firma non saprebbe quale environment usare.');
    writeSummary({ environment: result.environment });
    console.log(`Controllo del rilascio superato: ${refName} (${sha}), versione ${result.version}, firma con ${result.environment}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeSummary({ error: message });
    console.error(message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
