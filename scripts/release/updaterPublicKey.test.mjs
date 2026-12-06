// La chiave pubblica degli aggiornamenti (plugins.updater.pubkey in src-tauri/tauri.conf.json) è fissata qui per
// intero. Le app già installate controllano ogni aggiornamento con la chiave con cui sono state compilate: se
// cambiasse, gli aggiornamenti firmati con la chiave nuova verrebbero rifiutati e le app resterebbero ferme.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// minisign public key 2A7EBB710EA0137F, la chiave delle app distribuite dalla v1.0.0.
const EXPECTED_UPDATER_PUBLIC_KEY =
  'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDJBN0VCQjcxMEVBMDEzN0YKUldSL0U2QU9jYnQrS2p3QWxwODRJN3JVRG9sa1U1V0ROenB6TkpCRENIMHVLdGsyQW85bE02aDcK';

const CHANGED_KEY_MESSAGE =
  'La chiave pubblica degli aggiornamenti (plugins.updater.pubkey in src-tauri/tauri.conf.json) è cambiata: '
  + 'le app già installate la usano per controllare gli aggiornamenti e smetterebbero di accettare tutti quelli '
  + 'successivi. Se il cambio è voluto (nuova chiave), va deciso con Niko e serve un piano per le app installate.';

/** Ferma la CI con il messaggio che spiega la conseguenza, se la chiave della configurazione non è quella fissata. */
function assertUpdaterPublicKey(config) {
  const publicKey = config?.plugins?.updater?.pubkey;
  if (publicKey !== EXPECTED_UPDATER_PUBLIC_KEY) throw new Error(CHANGED_KEY_MESSAGE);
}

describe('chiave pubblica degli aggiornamenti', () => {
  it('è quella con cui controllano le app già installate', () => {
    const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
    expect(() => assertUpdaterPublicKey(config)).not.toThrow();
  });

  it('la chiave fissata è quella minisign 2A7EBB710EA0137F', () => {
    const decoded = Buffer.from(EXPECTED_UPDATER_PUBLIC_KEY, 'base64').toString('utf8');
    expect(decoded).toContain('minisign public key: 2A7EBB710EA0137F');
  });

  it('una chiave diversa o mancante ferma la CI spiegando che le app rifiuterebbero gli aggiornamenti', () => {
    const otherKey = Buffer.from('untrusted comment: minisign public key: 0000000000000000\nRWQAAAAA\n').toString('base64');
    for (const config of [
      { plugins: { updater: { pubkey: otherKey } } },
      { plugins: { updater: { pubkey: `${EXPECTED_UPDATER_PUBLIC_KEY} ` } } },
      { plugins: { updater: {} } },
      {},
    ]) {
      expect(() => assertUpdaterPublicKey(config)).toThrow(/smetterebbero di accettare tutti quelli successivi/);
    }
  });
});
