import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { createSeededEnv } from './support/seededEnv';
import { createTestApp, createTestEnv, crewDetails, getPath, readError, REQUIRED_DETAILS, sendJson, withSchedule } from './support/testApp';

/**
 * Test di caratterizzazione degli endpoint pubblici delle gare (sito dei risultati, senza accesso).
 * I campi si controllano con un elenco di campi AMMESSI: un campo in più (es. un ID Discord) o in meno fa fallire
 * il test, così ogni dato nuovo esposto al pubblico passa da una scelta esplicita.
 */

const RACE_FIELDS = [
  'championship',
  'duration',
  'endDate',
  'endTime',
  'id',
  'isTrackReversed',
  'name',
  'raceDate',
  'round',
  'startTime',
  'totalLaps',
  'trackConfiguration',
  'trackId',
  'trackName',
  'updatedAt',
];
const RACE_DETAIL_FIELDS = [...RACE_FIELDS, 'qualifying', 'results', 'weather'].sort();
const RESULT_FIELDS = ['carName', 'crewColor', 'crewName', 'crewNumber', 'gapMs', 'laps', 'penaltyMs', 'position'];
const QUALIFYING_FIELDS = ['carName', 'crewColor', 'crewName', 'crewNumber', 'position', 'q1Ms', 'q2Ms'];
const WEATHER_FIELDS = ['pattern', 'stintCount'];

const fieldsOf = (value: object) => Object.keys(value).sort();

type PublicRace = Record<string, unknown> & {
  results: (Record<string, unknown> & { position: number; crewNumber: number; penaltyMs: number | null })[];
  qualifying: Record<string, unknown>[];
  weather: Record<string, unknown> | null;
};

describe('endpoint pubblici delle gare: forma della risposta', () => {
  let env: Env;
  const handleRequest = createTestApp();

  beforeEach(async () => {
    env = await createSeededEnv();
  });

  it('GET /public/races: solo i campi ammessi, gare dalla più recente, anche quelle in programma', async () => {
    const response = await handleRequest(getPath('/public/races'), env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { races: Record<string, unknown>[] };
    expect(Object.keys(body)).toEqual(['races']);
    expect(body.races.map((race) => race.id)).toEqual([3, 2, 1]);
    for (const race of body.races) expect(fieldsOf(race)).toEqual(RACE_FIELDS);
  });

  it('GET /public/races/:id: solo i campi ammessi nella gara, nelle righe della classifica, delle qualifiche e nel meteo', async () => {
    const body = (await (await handleRequest(getPath('/public/races/2'), env)).json()) as { race: PublicRace };
    expect(Object.keys(body)).toEqual(['race']);
    expect(fieldsOf(body.race)).toEqual(RACE_DETAIL_FIELDS);
    expect(body.race.results.length).toBeGreaterThan(0);
    for (const result of body.race.results) expect(fieldsOf(result)).toEqual(RESULT_FIELDS);
    expect(body.race.qualifying.length).toBeGreaterThan(0);
    for (const row of body.race.qualifying) expect(fieldsOf(row)).toEqual(QUALIFYING_FIELDS);
    expect(fieldsOf(body.race.weather ?? {})).toEqual(WEATHER_FIELDS);
  });

  it('una gara in programma ha classifica e qualifiche vuote', async () => {
    const body = (await (await handleRequest(getPath('/public/races/3'), env)).json()) as { race: PublicRace };
    expect(fieldsOf(body.race)).toEqual(RACE_DETAIL_FIELDS);
    expect([body.race.results, body.race.qualifying]).toEqual([[], []]);
  });

  it('risposte pubbliche in JSON con la cache breve per il sito', async () => {
    for (const path of ['/public/races', '/public/races/1']) {
      const response = await handleRequest(getPath(path), env);
      expect([path, response.headers.get('Content-Type'), response.headers.get('Cache-Control')]).toEqual([
        path,
        'application/json; charset=utf-8',
        'public, max-age=60, stale-while-revalidate=300',
      ]);
    }
  });

  it('404 per gare inesistenti o id non validi, 405 per i metodi diversi da GET', async () => {
    for (const path of ['/public/races/99', '/public/races/1234567890', '/public/races/abc', '/public/races/1/', '/public/races/0']) {
      const response = await handleRequest(getPath(path), env);
      expect([path, response.status, await readError(response)]).toEqual([path, 404, 'not-found']);
    }
    for (const method of ['POST', 'PUT', 'DELETE'] as const) {
      const response = await handleRequest(sendJson(method, '/public/races/1', {}), env);
      expect([method, response.status]).toEqual([method, 405]);
    }
  });
});

describe('endpoint pubblici delle gare: penalità totali per posizione', () => {
  let env: Env;
  const handleRequest = createTestApp();
  const send = (method: 'POST' | 'PUT', path: string, body: unknown) => handleRequest(sendJson(method, path, body, 'token-director'), env);
  const raceWith = (round: number, raceDate: string) =>
    withSchedule({
      name: `Gara ${round}`,
      championship: REQUIRED_DETAILS.championship,
      duration: 6,
      round,
      trackId: null,
      raceDate,
      results: [
        { position: 1, crewId: 1, laps: 139 },
        { position: 2, crewId: 2, laps: 139, gapMs: 58_196 },
        { position: 3, crewId: 3, laps: 138 },
      ],
    });
  const penalty = (crews: { crewId: number; decision: string | null }[]) => ({ crews, violation: '2.3.1', document: 'code-of-conduct', reason: 'Contatto' });

  beforeEach(async () => {
    env = createTestEnv();
    for (const [name, number, carId] of [['Alfa', 16, 1], ['Beta', 44, 2], ['Gamma', 7, 1]] as const) {
      expect((await send('POST', '/crews', { name, number, ...crewDetails(carId) })).status).toBe(201);
    }
    expect((await send('POST', '/races', raceWith(1, '2026-11-08'))).status).toBe(201);
    expect((await send('POST', '/races', raceWith(2, '2026-11-15'))).status).toBe(201);
  });

  const penaltiesByNumber = async (raceId: number) => {
    const body = (await (await handleRequest(getPath(`/public/races/${raceId}`), env)).json()) as { race: PublicRace };
    return body.race.results.map((result) => [result.crewNumber, result.penaltyMs]);
  };

  it('senza penalità né cambi pilota: penaltyMs è null per tutti', async () => {
    expect(await penaltiesByNumber(1)).toEqual([
      [16, null],
      [44, null],
      [7, null],
    ]);
  });

  it('somma le penalità a tempo e quelle dei cambi pilota; reprimende e griglia non contano; le altre gare non si mescolano', async () => {
    // Gara 1: #44 prende 10 s e un cambio pilota fuori margine; #7 reprimenda e griglia; #16 coinvolta senza decisione.
    expect((await send('POST', '/races/1/penalties', penalty([{ crewId: 1, decision: null }, { crewId: 2, decision: 'time-10' }]))).status).toBe(201);
    expect((await send('POST', '/races/1/penalties', penalty([{ crewId: 3, decision: 'reprimand' }]))).status).toBe(201);
    expect((await send('POST', '/races/1/penalties', penalty([{ crewId: 3, decision: 'grid-2' }]))).status).toBe(201);
    // #16 si ferma per prima e riparte a 1:00; #44 si ferma 1 s dopo e riparte a 0:50: 9 s oltre il margine × 2,5 → 23 s (calcolati dal server).
    const swaps = await send('PUT', '/races/1/driver-swaps', {
      driverSwaps: [
        { swap: 1, crewId: 1, pitInMs: 3_600_000, pitOutMs: 60_000, isCancelled: false, notes: '' },
        { swap: 1, crewId: 2, pitInMs: 3_601_000, pitOutMs: 50_000, isCancelled: false, notes: '' },
      ],
    });
    expect(swaps.status).toBe(200);
    // Gara 2: 30 s alla #16, che non devono comparire nella gara 1.
    expect((await send('POST', '/races/2/penalties', penalty([{ crewId: 1, decision: 'time-30' }]))).status).toBe(201);

    expect(await penaltiesByNumber(1)).toEqual([
      [16, null],
      [44, 33_000],
      [7, null],
    ]);
    expect(await penaltiesByNumber(2)).toEqual([
      [16, 30_000],
      [44, null],
      [7, null],
    ]);
  });

  it('più penalità a tempo alla stessa vettura si sommano', async () => {
    expect((await send('POST', '/races/1/penalties', penalty([{ crewId: 3, decision: 'time-10' }]))).status).toBe(201);
    expect((await send('POST', '/races/1/penalties', penalty([{ crewId: 3, decision: 'time-30' }]))).status).toBe(201);
    expect(await penaltiesByNumber(1)).toEqual([
      [16, null],
      [44, null],
      [7, 40_000],
    ]);
  });
});
