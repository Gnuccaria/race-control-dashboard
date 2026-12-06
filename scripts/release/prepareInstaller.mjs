// Pensato per il job di compilazione del workflow «Installer desktop» (.github/workflows/desktop-release.yml), dopo
// `tauri build`: prende l'installer NSIS della versione (Tauri lo chiama con gli spazi del productName, es.
// `Race Control Dashboard_1.2.3_x64-setup.exe`) e lo copia in una cartella vuota con il nome che usano artifact,
// firma, release e latest.json (installerFileName, con i punti come la v1.0.1). Così il nome non dipende da come
// GitHub trasforma gli spazi al caricamento.
// Si lancia dalla radice del repository:
//   node scripts/release/prepareInstaller.mjs --version X.Y.Z --out <cartella> [--bundle-dir <cartella nsis>]
// Test: prepareInstaller.test.mjs.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { installerFileName } from './signRelease.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Cartella in cui `tauri build` lascia l'installer NSIS. */
export const DEFAULT_BUNDLE_DIR = join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis');

/** Nome che Tauri dà all'installer NSIS per Windows a 64 bit. */
export function tauriInstallerFileName(productName, version) {
  // installerFileName controlla anche la versione (X.Y.Z).
  installerFileName(version);
  return `${productName}_${version}_x64-setup.exe`;
}

/** productName dell'app, da src-tauri/tauri.conf.json. */
export function readProductName() {
  const { productName } = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  if (typeof productName !== 'string' || !productName) throw new Error('productName mancante in src-tauri/tauri.conf.json.');
  return productName;
}

/** Copia l'installer della versione in `outputDir` (vuota o da creare) e restituisce il percorso nuovo. */
export function prepareInstaller({ bundleDir = DEFAULT_BUNDLE_DIR, outputDir, productName = readProductName(), version }) {
  const sourceName = tauriInstallerFileName(productName, version);
  const sourcePath = join(bundleDir, sourceName);
  if (!existsSync(sourcePath)) {
    throw new Error(`Installer non trovato: ${sourceName} in ${bundleDir}. La compilazione non l'ha prodotto per la versione ${version}.`);
  }
  // Cartella vuota: nell'artifact deve finire solo questo installer.
  if (existsSync(outputDir) && readdirSync(outputDir).length > 0) {
    throw new Error(`La cartella di uscita ${outputDir} non è vuota: l'artifact deve contenere solo l'installer.`);
  }
  mkdirSync(outputDir, { recursive: true });
  const preparedPath = join(outputDir, installerFileName(version));
  copyFileSync(sourcePath, preparedPath);
  return preparedPath;
}

function main() {
  try {
    const { values } = parseArgs({
      options: {
        version: { type: 'string' },
        out: { type: 'string' },
        'bundle-dir': { type: 'string' },
      },
      strict: true,
    });
    if (!values.out) throw new Error('Manca --out <cartella>.');
    const preparedPath = prepareInstaller({
      bundleDir: values['bundle-dir'] ? resolve(values['bundle-dir']) : DEFAULT_BUNDLE_DIR,
      outputDir: resolve(values.out),
      version: values.version,
    });
    console.log(`Installer pronto: ${preparedPath}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
