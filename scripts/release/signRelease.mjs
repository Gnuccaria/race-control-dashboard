// Pensato per il job di firma del workflow «Installer desktop» (.github/workflows/desktop-release.yml), a cui si
// collega con il passaggio ai job separati. Tre passi, nell'ordine:
// 1. firma l'installer con la CLI di Tauri del mini progetto .github/firma/ (`tauri signer sign`): chiave e password
//    arrivano solo da TAURI_SIGNING_PRIVATE_KEY e TAURI_SIGNING_PRIVATE_KEY_PASSWORD, mai come argomenti;
// 2. controlla la firma con node:crypto, come faranno le app installate: formato minisign, solo l'algoritmo ED
//    (Ed25519 sull'impronta BLAKE2b-512 del file, quello che produce la CLI e che usa la v1.0.1), numero della chiave,
//    firma del file, firma del commento e versione scritta nel commento firmato;
// 3. scrive latest.json accanto all'installer, con la stessa struttura di quello della v1.0.1.
// La chiave pubblica del controllo dipende dall'environment: firma-rilascio usa sempre quella delle app
// (plugins.updater.pubkey in src-tauri/tauri.conf.json), firma-prova quella di prova (TAURI_SIGNING_PUBLIC_KEY).
// Si lancia dalla radice del repository:
//   node scripts/release/signRelease.mjs --installer <file> --version X.Y.Z --environment <firma-rilascio|firma-prova>
// Test: signRelease.test.mjs.
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { SIGNING_ENVIRONMENTS } from './checkReleaseRef.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Script della CLI di Tauri del mini progetto di firma, lanciato con node (uguale su Linux e Windows). */
export const DEFAULT_TAURI_CLI = join(ROOT, '.github', 'firma', 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

const RELEASE_DOWNLOAD_BASE = 'https://github.com/Gnuccaria/race-control-dashboard/releases/download';
/** Testo della release e note di latest.json, come nella v1.0.1. */
export const RELEASE_NOTES = 'Scarica l’installer per Windows qui sotto. Chi ha già l’app la riceve in automatico al prossimo avvio.';
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

// Formato minisign: algoritmo (2 byte), numero della chiave (8), poi firma (64) o chiave pubblica Ed25519 (32).
const PREHASHED_ALGORITHM = 'ED';
const PUBLIC_KEY_ALGORITHM = 'Ed';
const KEY_ID_LENGTH = 8;
const SIGNATURE_LENGTH = 64;
const PUBLIC_KEY_LENGTH = 32;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const TRUSTED_COMMENT_PREFIX = 'trusted comment: ';
const UNTRUSTED_COMMENT_PREFIX = 'untrusted comment: ';

function assertVersion(version) {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw new Error(`Versione non valida: ${JSON.stringify(version ?? null)} (attesa X.Y.Z).`);
  }
}

/** Nome dell'installer in artifact, firma, release e latest.json: quello della v1.0.1, con i punti. */
export function installerFileName(version) {
  assertVersion(version);
  return `Race.Control.Dashboard_${version}_x64-setup.exe`;
}

/**
 * Firma il file con `tauri signer sign` e restituisce il contenuto del .sig che la CLI scrive accanto.
 * La chiave resta nell'ambiente (`env`) del processo: negli argomenti ci sono solo versione e percorso.
 */
export function signInstaller({ file, version, cliPath = DEFAULT_TAURI_CLI, env = process.env, spawn = spawnSync }) {
  assertVersion(version);
  if (!env.TAURI_SIGNING_PRIVATE_KEY) {
    throw new Error('TAURI_SIGNING_PRIVATE_KEY mancante: la chiave di firma va nei segreti dell\'environment del job di firma.');
  }
  const signaturePath = `${file}.sig`;
  // Mai restituire una firma rimasta da un tentativo precedente.
  rmSync(signaturePath, { force: true });
  const result = spawn(process.execPath, [cliPath, 'signer', 'sign', '--app-version', version, file], {
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (result.status !== 0 || !existsSync(signaturePath)) {
    rmSync(signaturePath, { force: true });
    const reason = result.error?.message ?? `stato di uscita ${result.status}`;
    throw new Error(`Firma non riuscita con la CLI di Tauri (${reason}): controlla chiave e password dell'environment.`);
  }
  return readFileSync(signaturePath, 'utf8').trim();
}

/** Testo decodificato da una stringa base64, come Tauri scrive .sig e chiavi pubbliche. */
function decodeBase64Text(value, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || !BASE64_PATTERN.test(text)) throw new Error(`${label} non valida: non è base64.`);
  return Buffer.from(text, 'base64').toString('utf8');
}

function decodeBase64Line(line, expectedLength, label) {
  if (typeof line !== 'string' || !BASE64_PATTERN.test(line)) throw new Error(`${label} non valida: riga non in base64.`);
  const bytes = Buffer.from(line, 'base64');
  if (bytes.length !== expectedLength) throw new Error(`${label} non valida: lunghezza ${bytes.length} invece di ${expectedLength} byte.`);
  return bytes;
}

function parsePublicKey(publicKey) {
  const label = 'Chiave pubblica';
  const lines = decodeBase64Text(publicKey, label).split('\n').map((line) => line.trim());
  if (!lines[0]?.startsWith(UNTRUSTED_COMMENT_PREFIX)) throw new Error(`${label} non valida: formato minisign atteso.`);
  const bytes = decodeBase64Line(lines[1], 2 + KEY_ID_LENGTH + PUBLIC_KEY_LENGTH, label);
  if (bytes.subarray(0, 2).toString('latin1') !== PUBLIC_KEY_ALGORITHM) throw new Error(`${label} non valida: algoritmo sconosciuto.`);
  const keyId = bytes.subarray(2, 2 + KEY_ID_LENGTH);
  const key = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: bytes.subarray(2 + KEY_ID_LENGTH).toString('base64url') },
    format: 'jwk',
  });
  return { keyId, key };
}

function parseSignature(signature) {
  const label = 'Firma';
  const lines = decodeBase64Text(signature, label).split('\n').map((line) => line.replace(/\r$/, ''));
  const extraLines = lines.slice(4).filter((line) => line.trim() !== '');
  if (!lines[0]?.startsWith(UNTRUSTED_COMMENT_PREFIX) || !lines[2]?.startsWith(TRUSTED_COMMENT_PREFIX) || extraLines.length > 0) {
    throw new Error(`${label} non valida: formato minisign atteso (4 righe).`);
  }
  const bytes = decodeBase64Line(lines[1], 2 + KEY_ID_LENGTH + SIGNATURE_LENGTH, label);
  return {
    algorithm: bytes.subarray(0, 2).toString('latin1'),
    keyId: bytes.subarray(2, 2 + KEY_ID_LENGTH),
    fileSignature: bytes.subarray(2 + KEY_ID_LENGTH),
    trustedComment: lines[2].slice(TRUSTED_COMMENT_PREFIX.length),
    commentSignature: decodeBase64Line(lines[3], SIGNATURE_LENGTH, `${label} del commento`),
  };
}

/** Valore di un campo `nome:valore` del commento firmato (campi separati da tabulazioni). */
function trustedCommentField(trustedComment, name) {
  const field = trustedComment.split('\t').find((part) => part.startsWith(`${name}:`));
  return field?.slice(name.length + 1);
}

/**
 * Controlla la firma di `file` con `publicKey` (base64, come plugins.updater.pubkey). Rigido: accetta solo
 * l'algoritmo ED e, se `expectedVersion` è dato, solo una firma legata a quella versione. Lancia un errore con il
 * motivo, altrimenti restituisce il commento firmato.
 */
export function verifySignature({ file, signature, publicKey, expectedVersion }) {
  const parsed = parseSignature(signature);
  const { keyId, key } = parsePublicKey(publicKey);
  if (parsed.algorithm !== PREHASHED_ALGORITHM) {
    throw new Error(`Algoritmo della firma non ammesso: ${JSON.stringify(parsed.algorithm)} (atteso ${PREHASHED_ALGORITHM}).`);
  }
  if (!parsed.keyId.equals(keyId)) {
    throw new Error('La firma è stata fatta con un\'altra chiave: il numero della chiave non corrisponde alla chiave pubblica.');
  }
  const digest = createHash('blake2b512').update(readFileSync(file)).digest();
  if (!verify(null, digest, key, parsed.fileSignature)) {
    throw new Error(`Firma del file non valida per ${basename(file)}: file modificato o firma di un altro file.`);
  }
  const signedComment = Buffer.concat([parsed.fileSignature, Buffer.from(parsed.trustedComment, 'utf8')]);
  if (!verify(null, signedComment, key, parsed.commentSignature)) {
    throw new Error('Firma del commento non valida: il commento firmato è stato alterato.');
  }
  if (expectedVersion !== undefined) {
    const signedVersion = trustedCommentField(parsed.trustedComment, 'version');
    if (signedVersion !== expectedVersion) {
      throw new Error(`La firma è legata alla versione ${JSON.stringify(signedVersion ?? null)}, non a ${expectedVersion}.`);
    }
  }
  return { trustedComment: parsed.trustedComment };
}

/**
 * Chiave pubblica del controllo. firma-rilascio: sempre quella delle app; se dall'ambiente ne arriva una diversa,
 * si ferma (un errore di configurazione, non una scelta). firma-prova: quella di prova, obbligatoria.
 */
export function choosePublicKey({ environment, configPublicKey, envPublicKey }) {
  const fromEnv = envPublicKey?.trim();
  if (environment === SIGNING_ENVIRONMENTS.release) {
    if (fromEnv && fromEnv !== configPublicKey.trim()) {
      throw new Error('TAURI_SIGNING_PUBLIC_KEY è diversa dalla chiave pubblica delle app (tauri.conf.json): con firma-rilascio si controlla solo con quella delle app.');
    }
    return configPublicKey;
  }
  if (environment === SIGNING_ENVIRONMENTS.test) {
    if (!fromEnv) throw new Error('TAURI_SIGNING_PUBLIC_KEY mancante: con firma-prova serve la chiave pubblica di prova dell\'environment.');
    return fromEnv;
  }
  throw new Error(`Environment di firma sconosciuto: ${JSON.stringify(environment ?? null)}.`);
}

/** latest.json, letto dalle app all'avvio: stessa struttura della v1.0.1. */
export function buildLatestJson({ version, signature, pubDate = new Date() }) {
  const url = `${RELEASE_DOWNLOAD_BASE}/v${version}/${installerFileName(version)}`;
  const entry = { signature, url };
  return {
    version,
    notes: RELEASE_NOTES,
    pub_date: pubDate.toISOString(),
    platforms: { 'windows-x86_64': { ...entry }, 'windows-x86_64-nsis': { ...entry } },
  };
}

function readConfigPublicKey() {
  const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const publicKey = config.plugins?.updater?.pubkey;
  if (typeof publicKey !== 'string' || !publicKey) throw new Error('plugins.updater.pubkey mancante in src-tauri/tauri.conf.json.');
  return publicKey;
}

function main() {
  try {
    const { values } = parseArgs({
      options: {
        installer: { type: 'string' },
        version: { type: 'string' },
        environment: { type: 'string' },
        cli: { type: 'string' },
      },
      strict: true,
    });
    const file = resolve(values.installer ?? '');
    const { version, environment } = values;
    assertVersion(version);
    if (!values.installer || basename(file) !== installerFileName(version)) {
      throw new Error(`Nome dell'installer inatteso: ${JSON.stringify(values.installer ?? null)}, atteso ${installerFileName(version)}.`);
    }
    if (!existsSync(file)) throw new Error(`Installer non trovato: ${file}.`);
    // La chiave pubblica si sceglie prima di firmare: un errore di configurazione ferma tutto senza usare la chiave.
    const publicKey = choosePublicKey({
      environment,
      configPublicKey: readConfigPublicKey(),
      envPublicKey: process.env.TAURI_SIGNING_PUBLIC_KEY,
    });
    const latestPath = join(dirname(file), 'latest.json');
    rmSync(latestPath, { force: true });
    // --cli serve ai test (la CI non installa .github/firma/): il workflow non lo passa mai.
    const signature = signInstaller({ file, version, cliPath: values.cli ? resolve(values.cli) : DEFAULT_TAURI_CLI });
    let trustedComment;
    try {
      ({ trustedComment } = verifySignature({ file, signature, publicKey, expectedVersion: version }));
    } catch (error) {
      // Una firma non controllata non deve restare su disco, dove un passo successivo potrebbe consegnarla.
      rmSync(`${file}.sig`, { force: true });
      throw error;
    }
    writeFileSync(latestPath, `${JSON.stringify(buildLatestJson({ version, signature }), null, 2)}\n`);
    console.log(`Firma controllata (${environment}): ${trustedComment}`);
    console.log(`Scritti ${basename(file)}.sig e latest.json.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
