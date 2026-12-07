import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/env';
import { CSP_HEADER_NAME, withSecurityHeaders } from '../src/http/securityHeaders';
import { createExceededLimiter } from './support/fakeRateLimiter';
import { createSeededEnv } from './support/seededEnv';
import { createTestApp, createTestEnv, getPath, sendJson } from './support/testApp';

/**
 * Intestazioni di sicurezza sulle risposte del Worker (criteri 10–12 della spec capability-e-csp).
 * Il nome dell'intestazione CSP si legge sempre da CSP_HEADER_NAME: il passaggio alla CSP bloccante non tocca i test.
 */

const WORKER_CSP = "default-src 'none'; frame-ancestors 'none'";
const REPORT_PDF_CSP = "frame-ancestors 'self'";
const REPORT_RATE_LIMIT_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'";

const reportPath = '/public/races/1/report.pdf?lang=it';

function expectCommonHeaders(response: Response) {
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
}

describe('intestazioni di sicurezza delle risposte del Worker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('JSON pubblico: nosniff, Referrer-Policy e CSP del Worker, con le intestazioni di cache invariate', async () => {
    const response = await createTestApp()(getPath('/public/races'), await createSeededEnv());
    expect(response.status).toBe(200);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
    expect(response.headers.get('Cache-Control')).toContain('max-age=60');
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
  });

  it('errori 404, 405 e 401: stesse intestazioni del Worker', async () => {
    const handleRequest = createTestApp();
    const env = createTestEnv();
    const responses = [
      await handleRequest(getPath('/inesistente'), env),
      await handleRequest(sendJson('DELETE', '/health', {}), env),
      await handleRequest(getPath('/crews'), env),
    ];
    expect(responses.map((response) => response.status)).toEqual([404, 405, 401]);
    for (const response of responses) {
      expectCommonHeaders(response);
      expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
    }
  });

  it('429 JSON del limite di frequenza: intestazioni aggiunte e Retry-After invariato', async () => {
    const env: Env = { ...createTestEnv(), RATE_LIMIT_TOKEN_ROUTES: createExceededLimiter() };
    const response = await createTestApp()(getPath('/crews', 'token-director'), env);
    expect(response.status).toBe(429);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
    expect(response.headers.get('Retry-After')).toBe('60');
  });

  it('500 per un errore imprevisto: anche la risposta del catch ha le intestazioni', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const brokenDatabase = {
      prepare() {
        throw new Error('database non disponibile');
      },
    } as unknown as Env['CREWS_DB'];
    const response = await createTestApp()(getPath('/public/races'), { ...createTestEnv(), CREWS_DB: brokenDatabase });
    expect(response.status).toBe(500);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
  });

  it('referto PDF: frame-ancestors self, con ETag, Cache-Control, Content-Disposition e X-Report-Cache invariati', async () => {
    const response = await createTestApp()(getPath(reportPath), await createSeededEnv());
    expect(response.status).toBe(200);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(REPORT_PDF_CSP);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('ETag')).toMatch(/^"[0-9a-f]{64}"$/);
    expect(response.headers.get('Cache-Control')).toBe('public, no-cache');
    expect(response.headers.get('Content-Disposition')).toMatch(/^inline; filename="/);
    expect(response.headers.get('X-Report-Cache')).toBe('miss');
    // Il corpo arriva intero: un PDF che comincia con la sua firma.
    expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
  });

  it('referto 304: frame-ancestors self, con ETag e Cache-Control invariati', async () => {
    const handleRequest = createTestApp();
    const env = await createSeededEnv();
    const etag = (await handleRequest(getPath(reportPath), env)).headers.get('ETag') ?? '';
    const response = await handleRequest(new Request(`https://race-control-api.test${reportPath}`, { headers: { 'If-None-Match': etag } }), env);
    expect(response.status).toBe(304);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(REPORT_PDF_CSP);
    expect(response.headers.get('ETag')).toBe(etag);
    expect(response.headers.get('Cache-Control')).toBe('public, no-cache');
  });

  it('pagina 429 del referto: CSP con lo stile in linea e frame-ancestors self, Retry-After invariato', async () => {
    const env: Env = { ...createTestEnv(), RATE_LIMIT_RACE_REPORT: createExceededLimiter() };
    const response = await createApp()(new Request(`https://race-control-api.test${reportPath}`, { headers: { 'CF-Connecting-IP': '203.0.113.7' } }), env);
    expect(response.status).toBe(429);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(REPORT_RATE_LIMIT_PAGE_CSP);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Retry-After')).toBe('60');
  });
});

describe('withSecurityHeaders', () => {
  const request = new Request('https://race-control-api.test/public/races');

  it('aggiunge le intestazioni anche a una risposta con intestazioni non modificabili, ricreandola', async () => {
    const immutable = Response.redirect('https://race-control-api.test/altrove', 302);
    expect(() => immutable.headers.set('X-Prova', '1')).toThrow();
    const response = withSecurityHeaders(request, immutable);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://race-control-api.test/altrove');
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
  });

  it('risposta 204 senza corpo: intestazioni aggiunte, Cache-Control invariato', async () => {
    const response = withSecurityHeaders(request, new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }));
    expect(response.status).toBe(204);
    expectCommonHeaders(response);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe(WORKER_CSP);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('non sostituisce le intestazioni già presenti', async () => {
    const original = new Response('{}', {
      status: 200,
      headers: { [CSP_HEADER_NAME]: "default-src 'self'", 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
    });
    const response = withSecurityHeaders(request, original);
    expect(response.headers.get(CSP_HEADER_NAME)).toBe("default-src 'self'");
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await response.text()).toBe('{}');
  });
});
