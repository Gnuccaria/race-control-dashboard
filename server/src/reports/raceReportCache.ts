import type { ReportBucket } from '../env';
import type { RaceReport } from './raceReportData';
import { type ReportLanguage, reportTexts } from './reportTexts';

/**
 * Cache del referto PDF su R2, legata ai dati: il nome del file contiene l'impronta del referto, quindi ogni modifica
 * di gara, risultati, penalità, cambi pilota o equipaggi produce un file nuovo e quello vecchio non si serve più
 * (lo cancella la regola di scadenza di 30 giorni del bucket). La stessa impronta è l'ETag delle risposte.
 */

/**
 * Versione della grafica del referto (raceReportPdf.ts). Va aumentata a ogni modifica del disegno del PDF: i file
 * già in R2 hanno l'impronta della versione precedente e non verranno più serviti. Lo ricorda il test fotografico
 * in server/test/raceReportCache.test.ts.
 */
export const REPORT_LAYOUT_VERSION = 1;

type StableValue = string | number | boolean | null | readonly StableValue[] | { readonly [key: string]: StableValue };

/** Confronto per unità di codice, indipendente dalla lingua e dalla collazione dell'ambiente. */
const compareCodeUnits = (first: string, second: string) => (first < second ? -1 : first > second ? 1 : 0);

/** Elenco in un ordine che non dipende dall'ordine di inserimento (per Map e Set). */
const sortedList = (values: StableValue[]): StableValue[] =>
  values.sort((first, second) => compareCodeUnits(JSON.stringify(first), JSON.stringify(second)));

/** Rende confrontabile un valore: chiavi degli oggetti in ordine, Map e Set come elenchi ordinati, funzioni tolte. */
function toStableValue(value: unknown): StableValue | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return undefined;
  if (value instanceof Map) return sortedList([...value.entries()].map(([key, entry]): StableValue => [toStableValue(key) ?? null, toStableValue(entry) ?? null]));
  if (value instanceof Set) return sortedList([...value].map((entry) => toStableValue(entry) ?? null));
  if (Array.isArray(value)) return value.map((entry: unknown) => toStableValue(entry) ?? null);
  const result: Record<string, StableValue> = {};
  for (const key of Object.keys(value).sort()) {
    const entry = toStableValue((value as Record<string, unknown>)[key]);
    if (entry !== undefined) result[key] = entry;
  }
  return result;
}

/** Serializzazione stabile: lo stesso contenuto dà sempre lo stesso testo. */
export const stableStringify = (value: unknown): string => JSON.stringify(toStableValue(value) ?? null);

/**
 * Impronta del referto: SHA-256 (esadecimale) del modello già costruito da buildRaceReport, dei testi fissi della sua
 * lingua (titoli e intestazioni, che il PDF legge da reportTexts) e di REPORT_LAYOUT_VERSION.
 */
export async function raceReportFingerprint(report: RaceReport): Promise<string> {
  const source = stableStringify({ layoutVersion: REPORT_LAYOUT_VERSION, report, texts: reportTexts(report.language) });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Nome del file in R2: <id gara>/<lingua del referto>/<impronta>.pdf (francese e tedesco usano il file inglese). */
export const reportCacheKey = (raceId: number, language: ReportLanguage, fingerprint: string) => `${raceId}/${language}/${fingerprint}.pdf`;

/** If-None-Match vale se uno dei suoi valori, tolto W/, è "<impronta>". */
export function matchesIfNoneMatch(header: string | null, fingerprint: string): boolean {
  if (!header) return false;
  return header.split(',').some((rawValue) => rawValue.trim().replace(/^W\//, '') === `"${fingerprint}"`);
}

/** Solo il tipo dell'errore nei log, senza messaggio né nome del file. */
const errorName = (error: unknown) => (error instanceof Error ? error.name : typeof error);

/** PDF già salvato, oppure null se manca o se R2 non risponde (la cache non impedisce mai di leggere il referto). */
export async function readCachedReport(bucket: ReportBucket | undefined, key: string): Promise<ReadableStream | null> {
  if (!bucket) return null;
  try {
    return (await bucket.get(key))?.body ?? null;
  } catch (readError) {
    console.warn(`Cache dei referti non disponibile in lettura (${errorName(readError)}): referto generato al momento`);
    return null;
  }
}

/** Salva il PDF appena generato; un errore di R2 lascia solo un avviso nei log. */
export async function storeCachedReport(bucket: ReportBucket | undefined, key: string, pdfBytes: Uint8Array): Promise<void> {
  if (!bucket) return;
  try {
    await bucket.put(key, pdfBytes, { httpMetadata: { contentType: 'application/pdf' } });
  } catch (writeError) {
    console.warn(`Cache dei referti non disponibile in scrittura (${errorName(writeError)}): referto servito senza salvarlo`);
  }
}
