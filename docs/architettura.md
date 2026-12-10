# Architettura

Riassunto per chi lavora sul codice. Le regole da seguire sempre sono in `CLAUDE.md`; le decisioni, con il perché, in `docs/decisioni/`; la procedura di rilascio in `docs/rilascio.md`.

## 1. Panoramica
- **App desktop** (Tauri 2 + React 19): per Organizzazione, Direzione Gara e Commissari Sportivi.
- **Sito pubblico dei risultati** (React): gare e classifiche per tutti; ticket di disconnessione e proteste per i piloti della lega.
- **Server**: un solo Worker Cloudflare (`server/`, nome `race-control-api`) che serve sia le API sia i file del sito, quindi sito e API hanno lo stesso indirizzo.
- **Regole comuni** in `shared/`, usate da app, sito e server.

App e sito leggono e scrivono gli stessi dati attraverso il server: quello che si inserisce nell'app compare subito sul sito.

## 2. App desktop
- Codice React in `src/` (React Compiler, Vite 8); funzionalità in `src/features/<nome>/`, parti generiche in `src/components` e `src/hooks`, chiamate al server in `src/services/serverApi.ts`, testi in `src/i18n/messages/` (4 lingue).
- Parte Rust in `src-tauri/src/`: `discord_oauth_redirect.rs` riceve il ritorno dell'accesso Discord su `http://127.0.0.1:47823/discord/callback`; `session_vault.rs` custodisce il token di rinnovo nel portachiavi del sistema.
- **Capability HTTP** (`src-tauri/capabilities/default.json`): l'app chiama solo l'API di Discord e l'indirizzo esatto del server (`https://race-control-api.race-control-dashboard.workers.dev/*`), senza caratteri jolly. Con un server non locale `vite.config.ts` ferma build e avvio se l'origine di `VITE_CREW_API_URL` non è quella consentita qui: un server nuovo va aggiunto qui con una PR. Solo in sviluppo locale, `src-tauri/tauri.local.conf.json` aggiunge `http://127.0.0.1:8787/*`.
- **Indirizzo del server**: `VITE_CREW_API_URL`, da `.env.production` (o dalla variabile di GitHub nel rilascio). La build di produzione si ferma se manca o se punta a `127.0.0.1`/`localhost`.
- **Aggiornamento automatico firmato**: all'avvio l'app legge `latest.json` dall'ultima release di GitHub (`plugins.updater` in `src-tauri/tauri.conf.json`) e installa solo aggiornamenti firmati con la chiave del progetto. Vedi `docs/rilascio.md`.

## 3. Sito pubblico
- Codice in `site/src/` (pagine, accesso, ticket, proteste, notifiche), build in `site/dist`.
- Il Worker serve i file del sito (`assets` in `server/wrangler.jsonc`, `not_found_handling: single-page-application`). I percorsi in `run_worker_first` passano invece sempre dal codice del server: ogni prefisso di API nuovo va aggiunto lì, altrimenti risponde la pagina del sito (controllo in `server/test/workerRoutes.test.ts`).
- **Intestazioni di sicurezza** (`nosniff`, `Referrer-Policy`, Content-Security-Policy bloccante): le pagine e i file statici le ricevono da `site/public/_headers`, le risposte del codice del Worker da `server/src/http/securityHeaders.ts`, all'uscita del gestore. I due devono coincidere (controllo in `server/test/siteHeaders.test.ts`). La CSP non va in un `<meta>` e il sito non ha script in linea: il tema iniziale sta in `site/public/theme-init.js`.
- Endpoint pubblici senza accesso: `/public/races`, `/public/races/:id`, `/health`.

## 4. Server
- Ingresso `server/src/index.ts`, rotte in `server/src/app.ts`, una cartella per area (`races`, `crews`, `championships`, `penalties`, `protests`, `tickets`, `cars`, `tracks`, `weather`, `reports`, `public`, …).
- **Accesso**: `withAccess(checkMembership, ruolo, gestore)` in `server/src/auth/authorizeRequest.ts` per l'app degli ufficiali; `authorizeSiteMember` (`server/src/siteAuth/siteDiscordAuth.ts`) per i piloti sul sito.
- **Limiti di frequenza**: per IP (solo `CF-Connecting-IP`; IPv6 per rete /64, in `server/src/http/rateLimitKey.ts`), binding Rate Limiting di Cloudflare (`ratelimits` in `server/wrangler.jsonc`, uguali in `wrangler.local.jsonc`), finestre di 60 s. In `handleRequest`, prima di instradare, `checkRateLimit` (`server/src/http/rateLimit.ts`) sceglie il gruppo: rotte con token (1200, anche ogni rotta nuova), accesso al sito (10), referto PDF (20, con una pagina HTML 429 in 4 lingue); elenco e pagina delle gare, disponibilità dei ticket e `/health` senza limite. Il quarto limite, verifiche verso Discord (60), sta in `lookupGuildMember`, dopo le memorie degli esiti. Oltre la soglia: 429 `too-many-requests` con `Retry-After: 60`. Binding assente o in errore: la richiesta passa. Soglie: `docs/specs/protezione-sovraccarico.md`.
- **Corpo delle richieste**: `readJsonBody` (`server/src/http/readJsonBody.ts`) accetta al massimo 2 KB; per corpi più grandi una costante `MAX_*_BODY_BYTES`.
- **Errori**: codice d'errore nella risposta JSON; l'app lo traduce con `ERROR_KIND_BY_SERVER_CODE` (`src/services/serverApi.ts`) e `messages.serverErrors`.
- **Test**: `server/test/`, con database SQLite in memoria (`node:sqlite`) e Discord simulato. I test di `shared/` girano qui.

## 5. Dati
- **D1** (SQLite), binding `CREWS_DB`, database `race-control`. Schema in `server/migrations/00NN_descrizione.sql`: solo migrazioni nuove, mai modifiche a quelle esistenti. Online si applicano con `npm run db:migrate:remote` prima del deploy.
- **`app_settings`** (chiave → testo, con chi l'ha cambiata): invio dei ticket aperto o chiuso, fonti scaricate dall'ultimo «Aggiorna dati» di vetture e tracciati.
- **R2**, binding `PROTEST_VIDEOS`: video delle proteste, cancellati dopo 30 giorni; il server risponde 410 per un video scaduto anche se R2 non l'ha ancora cancellato.
- **R2**, binding `RACE_REPORTS` (bucket `race-control-reports`, in locale `race-control-reports-local`): referti PDF già generati, con il nome `<id gara>/<lingua>/<impronta>.pdf` (francese e tedesco usano il file inglese). L'impronta (`server/src/reports/raceReportCache.ts`) è lo SHA-256 del modello del referto, dei testi fissi della lingua e di `REPORT_LAYOUT_VERSION`, ed è anche l'`ETag`: `If-None-Match` uguale → 304, poi il file di R2 (`X-Report-Cache: hit`), altrimenti PDF generato e salvato (`miss`). `Cache-Control: public, no-cache`. Senza bucket o con R2 in errore il PDF si genera comunque. Le copie vecchie le cancella una regola di scadenza di 30 giorni sul bucket, senza codice di pulizia.
- **Workers AI**, binding `AI`: traduzione delle penalità (`server/src/translation/`). In locale non c'è: traduzioni vuote.

## 6. Accesso e ruoli
- **Due applicazioni Discord**, entrambe client pubblici con PKCE, senza client secret:

  | Applicazione | ID | Dove è scritto | Reindirizzamenti |
  | --- | --- | --- | --- |
  | App desktop | `1570595596836937748` | `DISCORD_APPLICATION_ID` in `server/wrangler.jsonc`, `src/config/discordConfig.ts` | `http://127.0.0.1:47823/discord/callback` |
  | Sito | `1575983133726089216` | `DISCORD_SITE_APPLICATION_ID` in `server/wrangler.jsonc`, `shared/siteAuth.ts` | `https://<sito>/accesso/discord`, `http://localhost:5174/accesso/discord` |

- **Controllo dell'applicazione del token** (`server/src/discord/tokenApplication.ts`): il server chiede a Discord `/oauth2/@me` per quale applicazione e con quali scope è stato emesso il token, e accetta solo i propri. Un token del sito non vale per l'app e viceversa; un token emesso a un'altra applicazione non vale anche se l'utente ha il ruolo.
- **Ruoli**: il server legge il membro del server Discord della lega con il bot «Michael Masi» (`DISCORD_BOT_TOKEN`, segreto di Wrangler; `server/src/discord/guildMemberLookup.ts`):

  | Ruolo | Variabile del server | Variabile dell'app | Sezioni |
  | --- | --- | --- | --- |
  | Organizzazione | `DISCORD_ORGANIZATION_ROLE_ID` | `VITE_DISCORD_ORGANIZATION_ROLE_ID` | Gestione campionati ed equipaggi |
  | Direttore Gara | `DISCORD_REQUIRED_ROLE_ID` | `VITE_DISCORD_RACE_CONTROL_ROLE_ID` | Pre-gara, Direzione Gara, ticket |
  | Commissari Sportivi | `DISCORD_STEWARDS_ROLE_ID` | `VITE_DISCORD_STEWARDS_ROLE_ID` | Commissari, proteste, cambi pilota |

  Sul sito basta far parte del server Discord. L'app nasconde le sezioni degli altri ruoli, ma è il server che decide.
- **Sessione nell'app**: il token di rinnovo sta nel portachiavi del sistema (Gestione credenziali su Windows, Portachiavi su macOS, Secret Service su Linux), solo con «Ricorda l'accesso»; a ogni avvio il ruolo si ricontrolla.
- **Equipaggio di chi scrive dal sito**: solo dall'ID del ruolo Discord collegato nella scheda dell'equipaggio (unico per equipaggio); senza ruolo collegato non può mandare ticket né proteste.

## 7. Regole comuni e ora italiana
- Ogni regola (convalide, calcoli) sta in `shared/` e il server la ricontrolla sempre: l'app può essere manomessa. Esempio: la penalità dei cambi pilota la calcola sempre il server (coefficiente 2,5, margine 2 s).
- Date e orari di gare, qualifiche e proteste sono in ora italiana (`Europe/Rome`, `shared/raceSchedule.ts`), qualunque sia il fuso di chi usa app e sito. La sessione di una protesta (qualifiche o gara) si deduce dall'orario di invio (`shared/protestTimingRules.ts`).

## 8. Fonti esterne di vetture e tracciati
- Vetture: catalogo ufficiale di GT7 e BoP di gt-engine (`server/src/cars/carSources.ts`). Tracciati: wiki fandom di Gran Turismo e mappe di gt-engine (`server/src/tracks/trackSources.ts`).
- Flusso («Aggiorna dati» nell'app, solo Organizzazione): si scaricano le fonti, si mostra un'anteprima con gli abbinamenti fatti a mano, poi si salva. Le fonti scaricate restano in `app_settings`, così ricalcolo dell'anteprima e salvataggio riusano l'ultimo scaricamento (`server/src/sources/externalSource.ts`).
- Errori distinti: sito che non risponde (`unreachable`) o che ha cambiato struttura (`changed`).

## 9. Ambienti
- **Produzione**: Worker `race-control-api` su Cloudflare, D1 `race-control`, server Discord della lega. Ci lavorano l'installer e `npm run desktop:dev:online` (dati veri).
- **Locale** (opzione A): `server/wrangler.local.jsonc`, D1 locale con ID finto, R2 simulato, nessun Workers AI; applicazioni Discord vere ma server e bot Discord di prova. Comandi in `CLAUDE.md`, sezione «Ambiente locale».

| Servizio | In sviluppo locale |
| --- | --- |
| Accesso Discord (app e sito) | Applicazioni vere, account del server Discord di prova |
| Bot dei ruoli e messaggi nei canali | Bot di prova, solo nel server di prova |
| Workers AI | Nessun binding: traduzioni vuote |
| R2 (video delle proteste) | Simulato in locale da wrangler |
| Siti di vetture e tracciati | Veri, solo lettura |
| Mappe dei tracciati e YouTube | Caricati dal browser |
