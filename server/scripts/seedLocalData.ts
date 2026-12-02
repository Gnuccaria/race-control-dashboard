/**
 * Dati di esempio per il database locale (vedi seedLocal.ts): un campionato con auto, tracciati ed equipaggi,
 * due gare concluse (classifica, qualifiche, cambi pilota, una penalità), una gara in programma e un ticket di
 * disconnessione da esaminare. Qui si costruisce solo il testo SQL: nessun accesso a file o database, così il
 * test può applicarlo a un database in memoria con tutte le migrazioni.
 */
import { raceEndAfter } from '../../shared/raceSchedule';

/** Autore dei dati di esempio (al posto dell'ID Discord di chi li avrebbe creati). */
export const SEED_AUTHOR = 'seed-local';
export const SEED_CHAMPIONSHIP = 'Endurance di prova';

/** Chiavi di server/.dev.vars lette dallo script: canali e ruoli Discord degli equipaggi di prova, in ordine. */
export const SEED_CHANNEL_IDS_KEY = 'SEED_CREW_CHANNEL_IDS';
export const SEED_ROLE_IDS_KEY = 'SEED_CREW_ROLE_IDS';

const DISCORD_ID_PATTERN = /^\d{17,20}$/;

/** Le tabelle da svuotare, dalle più dipendenti alle più indipendenti (le chiavi esterne sono attive su D1). */
const TABLES_TO_CLEAR = [
  'protests',
  'disconnection_tickets',
  'driver_swaps',
  'race_weather',
  'race_qualifying',
  'penalty_crews',
  'penalties',
  'race_results',
  'races',
  'crew_championships',
  'crews',
  'car_championships',
  'championship_durations',
  'championships',
  'cars',
  'car_source_matches',
  'track_map_matches',
  'tracks',
  'app_settings',
] as const;

export interface SeedDiscordIds {
  /** Canali Discord degli equipaggi, nell'ordine degli equipaggi di esempio; quelli mancanti restano vuoti. */
  readonly channelIds: readonly string[];
  readonly roleIds: readonly string[];
}

/**
 * Legge da server/.dev.vars SOLO le due chiavi dei canali e dei ruoli (per nome): il resto del file, token del bot
 * compreso, non viene nemmeno conservato. Valori separati da virgole; ognuno deve essere un ID Discord.
 */
export function readSeedDiscordIds(devVarsText: string | null): { readonly ids: SeedDiscordIds; readonly problems: string[] } {
  const problems: string[] = [];
  const readList = (key: string): string[] => {
    const line = devVarsText?.split(/\r?\n/).find((candidate) => new RegExp(`^\\s*${key}\\s*=`).test(candidate));
    if (!line) return [];
    const value = line.slice(line.indexOf('=') + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
    const ids = value.split(',').map((id) => id.trim()).filter(Boolean);
    const invalid = ids.filter((id) => !DISCORD_ID_PATTERN.test(id));
    if (invalid.length > 0) problems.push(`${key}: non sono ID Discord: ${invalid.join(', ')}`);
    return ids;
  };
  return { ids: { channelIds: readList(SEED_CHANNEL_IDS_KEY), roleIds: readList(SEED_ROLE_IDS_KEY) }, problems };
}

/** Valore SQL: testo tra apici (con gli apici raddoppiati), numero, oppure NULL. */
const sqlValue = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? 'NULL' : typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;

const insert = (table: string, columns: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string =>
  `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${rows.map((row) => `  (${row.map(sqlValue).join(', ')})`).join(',\n')};`;

/** Chiave dei nomi unici: minuscolo con spazi normalizzati, come nel server. */
const nameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** "AAAA-MM-GG" spostato di un certo numero di giorni. */
function shiftDate(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const CARS = [
  { id: 1, manufacturer: 'Porsche', model: "911 RSR (991) '17", horsepower: 510, weightKg: 1243 },
  { id: 2, manufacturer: 'Ferrari', model: "488 GT3 Evo 2020", horsepower: 552, weightKg: 1285 },
  { id: 3, manufacturer: 'BMW', model: "M6 GT3 Sprint Model '16", horsepower: 568, weightKg: 1305 },
  { id: 4, manufacturer: 'Mercedes-AMG', model: "GT3 '20", horsepower: 557, weightKg: 1300 },
] as const;

const TRACKS = [
  { id: 1, name: 'Autodromo Nazionale Monza', lengthMeters: 5793, country: 'IT' },
  { id: 2, name: 'Circuit de Spa-Francorchamps', lengthMeters: 7004, country: 'BE' },
  { id: 3, name: 'Suzuka Circuit', lengthMeters: 5807, country: 'JP' },
] as const;

const CREWS = [
  { id: 1, name: 'Prova Racing', number: 7, color: '#E53935', carId: 1 },
  { id: 2, name: 'Squadra Locale', number: 12, color: '#1E88E5', carId: 2 },
  { id: 3, name: 'Test Motorsport', number: 21, color: '#43A047', carId: 3 },
  { id: 4, name: 'Esempio Corse', number: 33, color: '#FDD835', carId: 4 },
  { id: 5, name: 'Demo Endurance', number: 44, color: '#8E24AA', carId: 1 },
  { id: 6, name: 'Sviluppo Team', number: 88, color: '#FB8C00', carId: 2 },
] as const;

/** Ordine d'arrivo (ID degli equipaggi) e distacchi in millisecondi delle due gare concluse. */
const FINISHED_RACES = [
  { id: 1, round: 1, trackId: 1, daysFromToday: -14, totalLaps: 95, order: [3, 1, 2, 5, 4, 6], gapsMs: [null, 4_512, 18_270, 61_004, 92_330, null], lapsDown: [0, 0, 0, 0, 0, 2] },
  { id: 2, round: 2, trackId: 2, daysFromToday: -7, totalLaps: 72, order: [1, 2, 3, 6, 5, 4], gapsMs: [null, 1_208, 9_877, 33_450, 70_115, null], lapsDown: [0, 0, 0, 0, 0, 1] },
] as const;

/** Testo SQL che svuota il database locale e lo riempie con i dati di esempio. today = "AAAA-MM-GG". */
export function buildSeedSql(today: string, { channelIds, roleIds }: SeedDiscordIds): string {
  const statements: string[] = [
    '-- Dati di esempio per il database LOCALE (generati da server/scripts/seedLocal.ts).',
    ...TABLES_TO_CLEAR.map((table) => `DELETE FROM ${table};`),
  ];

  statements.push(
    insert(
      'cars',
      ['id', 'manufacturer', 'model', 'horsepower', 'weight_kg', 'car_group', 'drivetrain'],
      CARS.map((car) => [car.id, car.manufacturer, car.model, car.horsepower, car.weightKg, 'Gr.3', car.id === 1 ? 'RR' : 'FR']),
    ),
    insert(
      'tracks',
      ['id', 'name', 'name_key', 'length_meters', 'country', 'has_reverse_layout'],
      TRACKS.map((track) => [track.id, track.name, nameKey(track.name), track.lengthMeters, track.country, 0]),
    ),
    insert(
      'championships',
      ['id', 'name', 'name_key', 'created_by_discord_id', 'race_protest_hours'],
      [[1, SEED_CHAMPIONSHIP, nameKey(SEED_CHAMPIONSHIP), SEED_AUTHOR, 48]],
    ),
    insert('championship_durations', ['championship_id', 'hours', 'stint_minutes', 'start_time'], [[1, 3, 60, '21:00']]),
    insert('car_championships', ['car_id', 'championship'], CARS.map((car) => [car.id, SEED_CHAMPIONSHIP])),
    insert(
      'crews',
      ['id', 'name', 'name_key', 'number', 'color', 'created_by_discord_id', 'discord_channel_id', 'discord_role_id'],
      CREWS.map((crew, index) => [crew.id, crew.name, nameKey(crew.name), crew.number, crew.color, SEED_AUTHOR, channelIds[index] ?? null, roleIds[index] ?? null]),
    ),
    insert('crew_championships', ['crew_id', 'championship', 'car_id'], CREWS.map((crew) => [crew.id, SEED_CHAMPIONSHIP, crew.carId])),
  );

  const carOfCrew = (crewId: number) => CREWS.find((crew) => crew.id === crewId)?.carId ?? null;
  const raceColumns = ['id', 'championship', 'round', 'name', 'track_id', 'race_date', 'start_time', 'end_date', 'end_time', 'duration', 'total_laps', 'accepts_protests', 'created_by_discord_id'];
  /** Gare di 3 ore alle 21:00 (ora italiana): fine calcolata come nell'app. */
  const schedule = (raceDate: string) => {
    const end = raceEndAfter(raceDate, '21:00', 3);
    return [raceDate, '21:00', end?.endDate ?? null, end?.endTime ?? null, 3] as const;
  };
  statements.push(
    insert('races', raceColumns, [
      ...FINISHED_RACES.map((race) => [race.id, SEED_CHAMPIONSHIP, race.round, `Gara ${race.round}`, race.trackId, ...schedule(shiftDate(today, race.daysFromToday)), race.totalLaps, 0, SEED_AUTHOR]),
      // Gara in programma: niente classifica, proteste aperte.
      [3, SEED_CHAMPIONSHIP, 3, 'Gara 3', 3, ...schedule(shiftDate(today, 7)), null, 1, SEED_AUTHOR],
    ]),
    insert(
      'race_results',
      ['race_id', 'position', 'crew_id', 'laps', 'gap', 'car_id'],
      FINISHED_RACES.flatMap((race) =>
        race.order.map((crewId, index) => [race.id, index + 1, crewId, race.totalLaps - (race.lapsDown[index] ?? 0), race.gapsMs[index] ?? null, carOfCrew(crewId)]),
      ),
    ),
    // Qualifiche: Q2 solo per le posizioni 1–4 (vincolo della tabella).
    insert(
      'race_qualifying',
      ['race_id', 'position', 'crew_id', 'car_id', 'q1_ms', 'q2_ms'],
      FINISHED_RACES.flatMap((race) =>
        race.order.map((crewId, index) => [race.id, index + 1, crewId, carOfCrew(crewId), 107_000 + race.id * 30_000 + index * 350, index < 4 ? 106_500 + race.id * 30_000 + index * 300 : null]),
      ),
    ),
    // Cambi pilota della prima gara: tempi in millisecondi dalla partenza; uno con penalità, uno annullato.
    insert('driver_swaps', ['race_id', 'swap', 'crew_id', 'pit_in', 'pit_out', 'penalty', 'is_cancelled', 'notes'], [
      [1, 1, 3, 3_600_000, 3_652_000, null, 0, ''],
      [1, 1, 1, 3_610_500, 3_668_900, 5_000, 0, 'Sosta lunga'],
      [1, 1, 2, 3_595_000, 3_649_000, null, 1, 'Cambio non avvenuto'],
      [1, 2, 3, 7_205_000, 7_256_500, null, 0, ''],
    ]),
    insert('penalties', ['id', 'race_id', 'violation', 'reason', 'document', 'created_by_discord_id'], [
      [1, 2, 'Contatto evitabile', "Contatto alla curva 1 nel giro 12 che ha causato l'uscita di pista dell'altra vettura.", 'code-of-conduct', SEED_AUTHOR],
    ]),
    insert('penalty_crews', ['penalty_id', 'crew_id', 'decision'], [[1, 6, 'time-5']]),
    // Ticket di disconnessione da esaminare, inviato da un pilota dell'equipaggio 4.
    insert(
      'disconnection_tickets',
      ['id', 'crew_id', 'crew_number', 'crew_name', 'crew_role_id', 'position', 'gap_ms', 'disconnected_on_lap', 'submitted_by_discord_id', 'submitted_by_name', 'submitted_by_username', 'status'],
      [[1, 4, 33, 'Esempio Corse', roleIds[3] ?? null, 5, 25_400, 31, SEED_AUTHOR, 'Pilota di prova', 'pilota.prova', 'open']],
    ),
  );
  return `${statements.join('\n\n')}\n`;
}
