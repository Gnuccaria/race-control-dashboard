# Spec: lettura del corpo delle richieste entro il limite

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, sesta correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Ogni rotta che riceve JSON legge il corpo con `readJsonBody` (`server/src/http/readJsonBody.ts`), che ha un limite di byte per rotta (2 KB di base, `MAX_*_BODY_BYTES` dove serve di più). Rafforziamo la lettura: il server rifiuta subito un corpo dichiarato più grande del limite e, mentre legge, si ferma appena il corpo lo supera, anche se la dimensione dichiarata manca o non corrisponde. Così il limite vale durante la lettura e non solo dopo.

## Fuori ambito
- Il caricamento dei video delle proteste (`PUT /public/protests/:id/video`): non legge il corpo in memoria, lo passa in streaming a R2 dopo aver controllato `Content-Length` (obbligatorio, ≤ `PROTEST_VIDEO_MAX_BYTES`, 413 `video-too-large` oltre). Resta com'è.
- I valori dei limiti (`MAX_REQUEST_BODY_BYTES`, `MAX_RACE_BODY_BYTES`, `MAX_CHAMPIONSHIP_BODY_BYTES`, `MAX_PENALTY_BODY_BYTES`, `MAX_PROTEST_BODY_BYTES`, `MAX_WEATHER_BODY_BYTES`, `MAX_SITE_AUTH_BODY_BYTES`) e quale limite usa ogni rotta.
- Le convalide dei dati dopo la lettura (in `shared/` e nei gestori): invariate.
- Testi nuovi nell'app e nel sito per il 413: un client normale non supera mai i limiti (vedi «Vincoli tecnici»).
- Le risposte lette dal server (Discord, fonti esterne, R2): non sono corpi di richiesta.

## User story
Come Organizzazione, Direttore Gara e Commissari Sportivi voglio che il server resti disponibile anche se qualcuno manda richieste enormi, per non restare bloccato durante una gara.

## Criteri di accettazione
1. Dato un corpo JSON valido entro il limite della rotta (con o senza `Content-Length`), quando arriva, allora `readJsonBody` restituisce il valore letto, come oggi. Corpo non JSON o vuoto entro il limite: `undefined`, come oggi (i gestori rispondono con il loro errore di convalida).
2. Dato un `Content-Length` che è un intero valido maggiore del limite, quando arriva la richiesta, allora `readJsonBody` la rifiuta **senza leggere il corpo** (nessun byte letto dallo stream) e il server risponde **413** `{ "error": { "code": "request-too-large" } }`.
3. Dato un corpo senza `Content-Length` (stream) più grande del limite, quando lo si legge, allora la lettura si ferma appena i byte letti superano il limite, lo stream viene annullato (`cancel`) e il server risponde 413 `request-too-large`. I byte oltre il primo pezzo che supera il limite non vengono chiesti allo stream.
4. Dato un `Content-Length` falso (minore del corpo vero), quando lo si legge, allora vale il conteggio dei byte letti: oltre il limite, stessa risposta del criterio 3.
5. Il limite conta i **byte** ricevuti (UTF-8), non i caratteri: un corpo di caratteri accentati che supera il limite in byte è rifiutato anche se i caratteri sono meno del limite. Un corpo lungo esattamente il limite è accettato.
6. Il 413 vale per tutte le rotte che usano `readJsonBody`, comprese quelle che oggi scrivono `readJsonBody(...).catch(() => null)` (accesso al sito, disponibilità dei ticket, link YouTube ed esito delle proteste): il rifiuto per corpo troppo grande non diventa un errore di convalida (400/422).
7. Il 413 passa da `logErrorResponse` come gli altri errori ed è in `ApiErrorCode` (`server/src/http/jsonResponse.ts`).
8. Dato un corpo entro il limite che non è JSON valido (o è vuoto, o è JSON con dati non validi), allora ogni rotta risponde esattamente come oggi: stesso stato e stesso codice d'errore (es. 422 `invalid-crew`, 400 `invalid-request`).
9. Tutti i codici d'errore e le risposte esistenti restano invariati, compreso il 413 `video-too-large` del caricamento dei video. L'unica risposta nuova è il 413 `request-too-large` dei criteri 2-4; i test d'API esistenti passano senza modifiche.

## Casi limite ed errori
- `Content-Length` non numerico, negativo o con decimali: si ignora e si conta in streaming (criteri 3-4).
- `Content-Length` entro il limite ma corpo più lungo: criterio 4.
- Richiesta senza corpo (`request.body` nullo): `undefined`, come oggi con `request.text()` vuoto.
- UTF-8 non valido entro il limite: decodifica con sostituzione dei caratteri non validi, come fa oggi `request.text()`; poi `JSON.parse` decide.
- Errore dello stream durante la lettura (connessione interrotta): si comporta come oggi un errore di `request.text()`.
- Servizio esterno non raggiungibile: non c'entra, la lettura del corpo non chiama servizi esterni. Sulle rotte con token il token si verifica prima di leggere il corpo, come oggi.
- Permessi insufficienti: invariati (l'ordine accesso → corpo nei gestori non cambia).

## Vincoli tecnici
- Solo `server/`, nessuna dipendenza nuova. Lettura con `request.body.getReader()` e `TextDecoder` (API standard dei Worker e di Node 22, usato nei test).
- `readJsonBody` segnala il corpo troppo grande con un errore dedicato (es. `RequestBodyTooLargeError`, esportato dallo stesso file); un unico punto in `respond` (`server/src/app.ts`) lo trasforma nel 413. Gli errori imprevisti restano 500 `unexpected`.
- Il codice `request-too-large` non riceve testi nell'app né nel sito: l'app lo mostra come «errore imprevisto» con il dettaglio `HTTP 413 request-too-large` (`unexpectedResult` in `src/services/serverApi.ts`), il sito come errore generico. Ci arriva solo un client manomesso o guasto.
- ★ Regole in `shared/`, ricontrollate dal server: non si applica (è la lettura HTTP, solo nel server).
- ★ Testi in 4 lingue (it, en, fr, de): no, vedi sopra.
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno; nessun cambio di ruoli né di `run_worker_first`.
- ★ README da aggiornare: no (nessuna funzionalità visibile).

## Impatto sul codice esistente
- `server/src/http/readJsonBody.ts`: controllo di `Content-Length`, lettura in streaming con conteggio dei byte, errore dedicato.
- `server/src/app.ts`: in `respond`, l'errore dedicato diventa 413 `request-too-large` (registrato nei log).
- `server/src/http/jsonResponse.ts`: `request-too-large` in `ApiErrorCode`.
- `server/src/siteAuth/siteDiscordAuth.ts`, `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`: i `.catch(() => null)` dopo `readJsonBody` non devono inghiottire l'errore dedicato.
- Test nuovi: `server/test/readJsonBody.test.ts` (funzione) e un caso d'API per il 413.
- `.claude/skills/nuovo-endpoint/SKILL.md`, punto 4: una riga sul 413 oltre il limite.

## Punti che leggono un corpo di richiesta (verificati nel codice, dicembre 2026)
- Tutte le rotte JSON passano da `readJsonBody`: equipaggi, gare, penalità, campionati, piste, auto, meteo, ticket, proteste (invio, YouTube, esito) e accesso al sito (`session`, `refresh`, `sign-out`).
- Nessun gestore chiama `request.text()`, `request.json()`, `request.arrayBuffer()`, `request.formData()` o `request.blob()` fuori da `readJsonBody`.
- Unico altro uso di `request.body`: il caricamento del video, passato in streaming a R2 (fuori ambito, sopra).

## Prova manuale (Niko)
In `npm run server:dev`, da terminale:
- `curl -i -X POST http://127.0.0.1:8787/public/discord/session -H "Content-Type: application/json" --data-binary @grande.json` con un file da 10 KB: 413 `request-too-large`.
- Lo stesso con `-H "Transfer-Encoding: chunked"` (senza `Content-Length`): 413.
- Con il sito in `site:dev:local`: accesso, invio di un ticket e di una protesta funzionano come prima.

## Domande aperte
- Nessuna.
