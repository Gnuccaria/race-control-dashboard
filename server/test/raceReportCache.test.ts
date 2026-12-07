import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env, ReportBucket } from '../src/env';
import { buildRaceReport } from '../src/reports/raceReportData';
import { matchesIfNoneMatch, raceReportFingerprint, REPORT_LAYOUT_VERSION } from '../src/reports/raceReportCache';
import { renderRaceReportPdf } from '../src/reports/raceReportPdf';
import { createTestApp, createTestEnv, crewDetails, getPath, REQUIRED_DETAILS, sendJson, withSchedule } from './support/testApp';

// Generazione del PDF osservata: chiama sempre quella vera, ma conta le chiamate (il 304 non deve generare il PDF).
vi.mock('../src/reports/raceReportPdf', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/reports/raceReportPdf')>();
  return { ...original, renderRaceReportPdf: vi.fn(original.renderRaceReportPdf) };
});

/** Bucket R2 in memoria per i referti, con il conto delle letture e delle scritture. */
function memoryReportBucket() {
  const objects = new Map<string, Uint8Array>();
  const calls = { get: 0, put: 0 };
  const bucket: ReportBucket = {
    async put(key, value) {
      calls.put += 1;
      objects.set(key, value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(await new Response(value).arrayBuffer()));
    },
    async get(key) {
      calls.get += 1;
      const bytes = objects.get(key);
      return bytes ? { body: new Response(bytes).body as ReadableStream } : null;
    },
  };
  return { bucket, objects, calls };
}

const RACE = withSchedule({
  name: '1000 km di Suzuka',
  championship: REQUIRED_DETAILS.championship,
  duration: 6,
  round: 1,
  trackId: null,
  raceDate: '2026-11-08',
  results: [
    { position: 1, crewId: 1, laps: 139 },
    { position: 2, crewId: 2, laps: 139, gapMs: 58_196 },
  ],
});

const PENALTY = {
  crews: [{ crewId: 1, decision: null }, { crewId: 2, decision: 'time-10' }],
  violation: '2.3.1',
  document: 'code-of-conduct',
  reason: 'Contatto → curva 1',
};

const reportPath = (query = '') => `/public/races/1/report.pdf${query}`;
const withIfNoneMatch = (path: string, value: string) => new Request(`https://race-control-api.test${path}`, { headers: { 'If-None-Match': value } });
const pdfBytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer());

describe('cache del referto PDF (R2 ed ETag)', () => {
  let env: Env;
  let reports: ReturnType<typeof memoryReportBucket>;
  let handleRequest: ReturnType<typeof createTestApp>;
  const request = (method: 'POST' | 'PUT', path: string, body: unknown) => handleRequest(sendJson(method, path, body, 'token-director'), env);

  beforeEach(async () => {
    reports = memoryReportBucket();
    env = { ...createTestEnv(), RACE_REPORTS: reports.bucket };
    handleRequest = createTestApp();
    await request('POST', '/crews', { name: 'Alfa', number: 16, ...crewDetails(1) });
    await request('POST', '/crews', { name: 'Beta Café', number: 44, ...crewDetails(2) });
    await request('POST', '/races', RACE);
    await request('POST', '/races/1/penalties', PENALTY);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('la prima richiesta genera e salva il PDF (miss), la seconda lo legge da R2 (hit) con lo stesso ETag', async () => {
    const first = await handleRequest(getPath(reportPath('?lang=it')), env);
    expect(first.status).toBe(200);
    expect(first.headers.get('X-Report-Cache')).toBe('miss');
    const etag = first.headers.get('ETag');
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(first.headers.get('Cache-Control')).toBe('public, no-cache');
    expect(first.headers.get('Content-Type')).toBe('application/pdf');
    expect(first.headers.get('Content-Disposition')).toContain('filename="Referto di gara - 1000 km di Suzuka.pdf"');
    const firstBytes = await pdfBytesOf(first);
    // Nome del file in R2: <id gara>/<lingua del referto>/<impronta>.pdf.
    expect([...reports.objects.keys()]).toEqual([`1/it/${etag?.slice(1, -1)}.pdf`]);

    const second = await handleRequest(getPath(reportPath('?lang=it')), env);
    expect(second.status).toBe(200);
    expect(second.headers.get('X-Report-Cache')).toBe('hit');
    expect(second.headers.get('ETag')).toBe(etag);
    expect(second.headers.get('Cache-Control')).toBe('public, no-cache');
    expect(second.headers.get('Content-Type')).toBe('application/pdf');
    expect(second.headers.get('Content-Disposition')).toBe(first.headers.get('Content-Disposition'));
    expect(await pdfBytesOf(second)).toEqual(firstBytes);
    expect(reports.calls.put).toBe(1);
  });

  it('If-None-Match con l’impronta → 304 con lo stesso ETag, senza leggere R2', async () => {
    const etag = (await handleRequest(getPath(reportPath()), env)).headers.get('ETag') ?? '';
    const readsBefore = reports.calls.get;
    vi.mocked(renderRaceReportPdf).mockClear();
    for (const value of [etag, `W/${etag}`, `"altro", ${etag}`, `W/"altro", W/${etag}`]) {
      const response = await handleRequest(withIfNoneMatch(reportPath(), value), env);
      expect([value, response.status, response.headers.get('ETag'), response.headers.get('Cache-Control')]).toEqual([value, 304, etag, 'public, no-cache']);
      expect(await response.text()).toBe('');
    }
    // Né letture da R2 né generazione del PDF.
    expect(reports.calls.get).toBe(readsBefore);
    expect(renderRaceReportPdf).not.toHaveBeenCalled();
    // Un'impronta diversa non basta.
    expect((await handleRequest(withIfNoneMatch(reportPath(), '"altro"'), env)).status).toBe(200);
  });

  it('dopo la modifica di una penalità il PDF cambia, con un ETag nuovo; il vecchio If-None-Match riceve 200', async () => {
    const before = await handleRequest(getPath(reportPath()), env);
    const oldEtag = before.headers.get('ETag') ?? '';
    const oldBytes = await pdfBytesOf(before);

    expect((await request('PUT', '/races/1/penalties/1', { ...PENALTY, crews: [{ crewId: 1, decision: null }, { crewId: 2, decision: 'time-30' }] })).status).toBe(200);

    const after = await handleRequest(withIfNoneMatch(reportPath(), oldEtag), env);
    expect(after.status).toBe(200);
    expect(after.headers.get('X-Report-Cache')).toBe('miss');
    expect(after.headers.get('ETag')).not.toBe(oldEtag);
    expect(await pdfBytesOf(after)).not.toEqual(oldBytes);
  });

  it('dopo la modifica dei risultati il PDF cambia, con un ETag nuovo; il vecchio If-None-Match riceve 200', async () => {
    const before = await handleRequest(getPath(reportPath()), env);
    const oldEtag = before.headers.get('ETag') ?? '';
    const oldBytes = await pdfBytesOf(before);

    const results = [
      { position: 1, crewId: 2, laps: 140 },
      { position: 2, crewId: 1, laps: 139 },
    ];
    expect((await request('PUT', '/races/1', { ...RACE, results })).status).toBe(200);

    const after = await handleRequest(withIfNoneMatch(reportPath(), oldEtag), env);
    expect(after.status).toBe(200);
    expect(after.headers.get('X-Report-Cache')).toBe('miss');
    expect(after.headers.get('ETag')).not.toBe(oldEtag);
    expect(await pdfBytesOf(after)).not.toEqual(oldBytes);
  });

  it('francese e inglese usano lo stesso file; italiano e inglese no', async () => {
    const english = await handleRequest(getPath(reportPath('?lang=en')), env);
    const french = await handleRequest(getPath(reportPath('?lang=fr')), env);
    expect(french.headers.get('X-Report-Cache')).toBe('hit');
    expect(french.headers.get('ETag')).toBe(english.headers.get('ETag'));
    const italian = await handleRequest(getPath(reportPath('?lang=it')), env);
    expect(italian.headers.get('X-Report-Cache')).toBe('miss');
    expect(italian.headers.get('ETag')).not.toBe(english.headers.get('ETag'));
    expect([...reports.objects.keys()].map((key) => key.split('/').slice(0, 2).join('/')).sort()).toEqual(['1/en', '1/it']);
  });

  it('senza bucket il PDF si genera e si serve, con l’ETag', async () => {
    env = { ...env, RACE_REPORTS: undefined };
    const response = await handleRequest(getPath(reportPath()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toMatch(/^"[0-9a-f]{64}"$/);
    expect((await PDFDocument.load(await pdfBytesOf(response))).getPageCount()).toBe(2);
  });

  it('se R2 dà errore in lettura o in scrittura il PDF si serve lo stesso, con un avviso nei log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing: ReportBucket = {
      get: () => Promise.reject(new Error('R2 non disponibile')),
      put: () => Promise.reject(new Error('R2 non disponibile')),
    };
    env = { ...env, RACE_REPORTS: failing };
    const response = await handleRequest(getPath(reportPath()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toMatch(/^"[0-9a-f]{64}"$/);
    expect((await PDFDocument.load(await pdfBytesOf(response))).getPageCount()).toBe(2);
    expect(warn).toHaveBeenCalled();

    // Solo la scrittura in errore.
    const readable = memoryReportBucket();
    env = { ...env, RACE_REPORTS: { get: readable.bucket.get, put: () => Promise.reject(new Error('R2 pieno')) } };
    warn.mockClear();
    const writeFailed = await handleRequest(getPath(reportPath()), env);
    expect([writeFailed.status, writeFailed.headers.get('X-Report-Cache')]).toEqual([200, 'miss']);
    expect((await PDFDocument.load(await pdfBytesOf(writeFailed))).getPageCount()).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('scrittura'));
  });

  it('gara inesistente → 404 come oggi, senza toccare R2', async () => {
    expect((await handleRequest(getPath('/public/races/9/report.pdf'), env)).status).toBe(404);
    expect(reports.calls).toEqual({ get: 0, put: 0 });
  });
});

describe('If-None-Match', () => {
  const fingerprint = 'a'.repeat(64);
  it('vale se uno dei valori, tolto W/, è uguale all’impronta', () => {
    expect(matchesIfNoneMatch(`"${fingerprint}"`, fingerprint)).toBe(true);
    expect(matchesIfNoneMatch(`W/"${fingerprint}"`, fingerprint)).toBe(true);
    expect(matchesIfNoneMatch(`"b", W/"${fingerprint}"`, fingerprint)).toBe(true);
    expect(matchesIfNoneMatch(null, fingerprint)).toBe(false);
    expect(matchesIfNoneMatch('', fingerprint)).toBe(false);
    expect(matchesIfNoneMatch(fingerprint, fingerprint)).toBe(false);
    expect(matchesIfNoneMatch(`"${fingerprint}x"`, fingerprint)).toBe(false);
  });
});

describe('impronta del referto', () => {
  const SAMPLE_LEADER = { position: 1, crewId: 1, crewNumber: 16, crewName: 'Alfa', carManufacturer: 'Ferrari', laps: 139, gapMs: null };
  const SAMPLE_SECOND = { position: 2, crewId: 2, crewNumber: 44, crewName: 'Beta Café', carManufacturer: 'Porsche', laps: 139, gapMs: 58_196 };
  const SAMPLE_PENALTY = {
    crews: [{ crewId: 1, decision: null, reprimandNumber: null }, { crewId: 2, decision: 'time-10' as const, reprimandNumber: null }],
    violation: '2.3.1',
    document: 'code-of-conduct' as const,
    reason: 'Contatto in curva 1',
    english: { reason: 'Contact at turn 1' },
  };
  const SAMPLE_INPUT = {
    title: '1000 km di Suzuka',
    round: 6,
    durationHours: 6,
    results: [SAMPLE_LEADER, SAMPLE_SECOND],
    penalties: [SAMPLE_PENALTY],
    driverSwaps: [{ crewId: 2, penaltyMs: 1_515, isCancelled: false }],
    crewNumberById: new Map([[1, 16], [2, 44]]),
    language: 'it' as const,
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('cambia con qualsiasi dato del referto e con la lingua', async () => {
    const base = await raceReportFingerprint(buildRaceReport(SAMPLE_INPUT));
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(await raceReportFingerprint(buildRaceReport(SAMPLE_INPUT))).toBe(base);
    const variants = [
      { ...SAMPLE_INPUT, title: 'Altra gara' },
      { ...SAMPLE_INPUT, language: 'en' as const },
      { ...SAMPLE_INPUT, driverSwaps: [] },
      { ...SAMPLE_INPUT, penalties: [{ ...SAMPLE_PENALTY, reason: 'Contatto in curva 2' }] },
      { ...SAMPLE_INPUT, results: [SAMPLE_LEADER] },
    ];
    for (const variant of variants) expect(await raceReportFingerprint(buildRaceReport(variant))).not.toBe(base);
    // La traduzione salvata conta nel referto inglese.
    const english = { ...SAMPLE_INPUT, language: 'en' as const };
    const translated = { ...english, penalties: [{ ...SAMPLE_PENALTY, english: { reason: 'Contact at turn 2' } }] };
    expect(await raceReportFingerprint(buildRaceReport(translated))).not.toBe(await raceReportFingerprint(buildRaceReport(english)));
  });

  it('fotografia di un referto di esempio: impronta e byte del PDF', async () => {
    // Se questo test fallisce perché è cambiata la grafica (raceReportPdf.ts), i testi fissi o la libreria del PDF,
    // aumenta REPORT_LAYOUT_VERSION in server/src/reports/raceReportCache.ts e aggiorna i due valori qui sotto:
    // senza la nuova versione il server continuerebbe a servire da R2 i PDF disegnati con la grafica vecchia.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    const report = buildRaceReport(SAMPLE_INPUT);
    const pdfHash = createHash('sha256').update(await renderRaceReportPdf(report)).digest('hex');
    expect({ version: REPORT_LAYOUT_VERSION, fingerprint: await raceReportFingerprint(report), pdfHash }).toEqual({
      version: 1,
      fingerprint: '2a3676c39b9a7830b70bf5f67c6b256b38bb67c133c4edea6341c732ca341ad2',
      pdfHash: '5e174c8a9f6bd1d3d4e8310abfe95ebe7625a6d6dab93699b3550f6689c0fd28',
    });
  });
});
