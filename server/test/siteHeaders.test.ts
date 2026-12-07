import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_TYPE_OPTIONS, CSP_HEADER_NAME, PAGE_CSP, REFERRER_POLICY } from '../src/http/securityHeaders';

/**
 * site/public/_headers (intestazioni di pagine e file statici del sito) deve restare coerente con securityHeaders.ts
 * (criterio 12 della spec capability-e-csp). Il nome dell'intestazione CSP si legge sempre da CSP_HEADER_NAME:
 * il passaggio alla CSP bloccante cambia la costante e _headers, non questo test.
 */

const HEADERS_PATH = join(import.meta.dirname, '..', '..', 'site', 'public', '_headers');

/** Regole del formato _headers: una riga di percorso senza rientro, poi righe rientrate «Nome: valore»; # per i commenti. */
function parseHeadersFile(text: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine.trim() === '' || rawLine.trim().startsWith('#')) continue;
    if (!/^\s/.test(rawLine)) {
      current = new Map();
      rules.set(rawLine.trim(), current);
      continue;
    }
    if (!current) throw new Error(`Intestazione fuori da una regola: ${rawLine}`);
    const separator = rawLine.indexOf(':');
    if (separator < 0) throw new Error(`Riga senza «:»: ${rawLine}`);
    // I nomi delle intestazioni non distinguono maiuscole e minuscole.
    const name = rawLine.slice(0, separator).trim().toLowerCase();
    // Cloudflare unirebbe i valori ripetuti con una virgola: per la CSP vorrebbe dire due policy diverse.
    if (current.has(name)) throw new Error(`Intestazione ripetuta: ${name}`);
    current.set(name, rawLine.slice(separator + 1).trim());
  }
  return rules;
}

const REPORT_ONLY_SUFFIX = '-Report-Only';
/** L'altra variante della CSP (bloccante se la costante è Report-Only, e viceversa), da non avere in _headers. */
const otherCspHeaderName = CSP_HEADER_NAME.endsWith(REPORT_ONLY_SUFFIX)
  ? CSP_HEADER_NAME.slice(0, -REPORT_ONLY_SUFFIX.length)
  : `${CSP_HEADER_NAME}${REPORT_ONLY_SUFFIX}`;

describe('intestazioni di pagine e file statici del sito (site/public/_headers)', () => {
  it('il file esiste, così Vite lo copia in site/dist e gli asset statici lo applicano', () => {
    expect(existsSync(HEADERS_PATH)).toBe(true);
  });

  const readRules = () => parseHeadersFile(readFileSync(HEADERS_PATH, 'utf8'));

  it('ha una sola regola, valida per tutti i percorsi', () => {
    expect([...readRules().keys()]).toEqual(['/*']);
  });

  it('CSP delle pagine con lo stesso nome di intestazione e lo stesso valore del server', () => {
    const headers = readRules().get('/*');
    expect(headers?.get(CSP_HEADER_NAME.toLowerCase())).toBe(PAGE_CSP);
    expect(headers?.has(otherCspHeaderName.toLowerCase())).toBe(false);
  });

  it('nosniff e Referrer-Policy uguali a quelli del server', () => {
    const headers = readRules().get('/*');
    expect(headers?.get('x-content-type-options')).toBe(CONTENT_TYPE_OPTIONS);
    expect(headers?.get('referrer-policy')).toBe(REFERRER_POLICY);
  });

  // Aggiungendo un'intestazione del backlog (es. Strict-Transport-Security) va aggiornato anche questo numero.
  it('nessuna altra intestazione, per non allontanarsi dalla spec', () => {
    expect(readRules().get('/*')?.size).toBe(3);
  });
});
