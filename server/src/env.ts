import type { SqlDatabase } from './database/sqlDatabase';
import type { TranslationModel } from './translation/penaltyTranslation';

/** Binding e variabili configurati in wrangler.jsonc. */
export interface Env {
  readonly CREWS_DB: SqlDatabase;
  /** ID dell'applicazione Discord dell'app desktop (pubblico): gli endpoint dell'app accettano solo i suoi token. */
  readonly DISCORD_APPLICATION_ID: string;
  /** ID dell'applicazione Discord del sito (pubblico): accesso dei piloti; gli endpoint /public/ accettano solo i suoi token. */
  readonly DISCORD_SITE_APPLICATION_ID: string;
  readonly DISCORD_GUILD_ID: string;
  /** Ruolo Organizzazione: Gestisci campionato (equipaggi, gare, penalità). */
  readonly DISCORD_ORGANIZATION_ROLE_ID: string;
  /** Ruolo Direttore Gara: strumenti della Direzione Gara. */
  readonly DISCORD_REQUIRED_ROLE_ID: string;
  /** Ruolo Commissari Sportivi: strumenti dei Commissari (proteste, cambi pilota). */
  readonly DISCORD_STEWARDS_ROLE_ID: string;
  /** Token del bot Discord "Michael Masi" (segreto: `npx wrangler secret put DISCORD_BOT_TOKEN`): legge i nomi dei ruoli. */
  readonly DISCORD_BOT_TOKEN?: string;
  /** Workers AI, per tradurre in inglese le penalità; senza (test, sviluppo offline) le traduzioni restano vuote. */
  readonly AI?: TranslationModel;
  /** Bucket R2 dei video delle proteste (`npx wrangler r2 bucket create race-control-protest-videos`). */
  readonly PROTEST_VIDEOS?: VideoBucket;
  /** Bucket R2 dei referti PDF già generati (`race-control-reports`); senza, il referto si genera a ogni richiesta. */
  readonly RACE_REPORTS?: ReportBucket;
  // Limiti di frequenza per IP (binding `ratelimits` di wrangler.jsonc); senza binding non si applica nessun limite.
  /** Rotte che verificano un token e ogni rotta non elencata altrove: 1200 richieste al minuto. */
  readonly RATE_LIMIT_TOKEN_ROUTES?: RateLimiter;
  /** Inizio, rinnovo e fine dell'accesso al sito: 10 al minuto. */
  readonly RATE_LIMIT_SITE_SIGN_IN?: RateLimiter;
  /** Referto PDF pubblico: 20 al minuto. */
  readonly RATE_LIMIT_RACE_REPORT?: RateLimiter;
  /** Verifiche dei token che devono davvero interrogare Discord (nessuna memoria le copre): 60 al minuto. */
  readonly RATE_LIMIT_DISCORD_CHECKS?: RateLimiter;
}

/** La parte del binding Rate Limiting di Cloudflare usata dal server (così i test possono usare un contatore finto). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** La parte dell'API di R2 usata dal server (così i test possono usare un bucket in memoria). */
export interface VideoBucket {
  put(key: string, value: ReadableStream | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ readonly body: ReadableStream; readonly size: number; readonly httpMetadata?: { contentType?: string } } | null>;
  delete(key: string): Promise<void>;
}

/** La parte dell'API di R2 usata per i referti PDF (così i test possono usare un bucket in memoria). */
export interface ReportBucket {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ readonly body: ReadableStream } | null>;
}
