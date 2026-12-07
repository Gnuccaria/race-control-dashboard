import type { RateLimiter } from '../../src/env';

/**
 * Limitatori finti in memoria, con la stessa interfaccia del binding Rate Limiting di Cloudflare.
 * Registrano le chiavi ricevute, così i test controllano anche su quale chiave si conta.
 */

export interface RecordingRateLimiter extends RateLimiter {
  readonly keys: string[];
}

/** Conta per chiave: le prime `threshold` richieste passano, le altre no. */
export function createCountingLimiter(threshold: number): RecordingRateLimiter & { readonly countOf: (key: string) => number } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    countOf: (key) => counts.get(key) ?? 0,
    limit({ key }) {
      keys.push(key);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return Promise.resolve({ success: count <= threshold });
    },
  };
}

/** Risponde sempre «soglia superata». */
export function createExceededLimiter(): RecordingRateLimiter {
  const keys: string[] = [];
  return {
    keys,
    limit({ key }) {
      keys.push(key);
      return Promise.resolve({ success: false });
    },
  };
}

/** Il binding risponde con un errore. */
export function createFailingLimiter(): RecordingRateLimiter {
  const keys: string[] = [];
  return {
    keys,
    limit({ key }) {
      keys.push(key);
      return Promise.reject(new Error('limitatore non disponibile'));
    },
  };
}
