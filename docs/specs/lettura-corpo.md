# Spec: lettura del corpo delle richieste entro il limite

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, sesta correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Ogni rotta che riceve JSON legge il corpo con `readJsonBody` (`server/src/http/readJsonBody.ts`), che ha un limite di byte per rotta (2 KB di base, `MAX_*_BODY_BYTES` dove serve di più). Rafforziamo la lettura: il server rifiuta subito un corpo dichiarato più grande del limite e, mentre legge, si ferma appena il corpo lo supera, anche se la dimensione dichiarata manca o non corrisponde. Così il limite vale durante la lettura e non solo dopo.

## Fuori ambito
- Il caricamento dei video delle proteste (`PUT /public/protests/:id/video`): non legge il corpo in memoria, lo passa in streaming a R2 dopo aver controllato `Content-Length` (obbligatorio, ≤ `PROTEST_VIDEO_MAX_BYTES`, 413 `video-too-large` oltre). Resta com'è.
- I valori dei limiti (`MAX_REQUEST_BODY_BYTES`, `MAX_RACE_BODY_BYTES`, `MAX_CHAMPIONSHIP_BODY_BYTES`, `MAX_PENALTY_BODY_BYTES`, `MAX_PROTEST_BODY_BYTES`, `MAX_WEATHER_BODY_BYTES`, `MAX_SITE_AUTH_BODY_BYTES`) e quale limite usa ogni rotta.
- Le convalide dei dati dopo la lettura (in `shared/` e nei gestori): invariate.
- Limiti di lunghezza dei campi nei moduli dell'app e del sito: la verifica è più sotto («Moduli e limiti del server»), le eventuali correzioni si decidono dopo.
- Il 413 dell'accesso al sito (`/public/discord/session`, `refresh`, `sign-out`): i corpi li scrive il sito, non chi lo usa; resta l'errore generico dell'accesso.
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
9. Tutti i codici d'errore e le risposte esistenti restano invariati, compreso il 413 `video-too-large` del caricamento dei video. L'unica risposta nuova è il 413 `request-too-large` dei criteri 2-4; i test d'API esistenti passano senza modifiche, tranne l'attesa di `server/test/crewsApi.test.ts` sul corpo oltre il limite di `POST /crews`, che passa da 400 a 413 (deciso da Niko durante il task: contraddiceva il criterio 2).
10. Dato un 413 `request-too-large`, quando arriva all'app, allora l'app mostra il testo dedicato (`messages.serverErrors['request-too-large']`), non «errore imprevisto».
11. Dato un 413 `request-too-large`, quando arriva al modulo dei ticket, al modulo delle proteste o al link YouTube di una protesta sul sito, allora il sito mostra lo stesso testo dell'app.

## Casi limite ed errori
- `Content-Length` non numerico, negativo o con decimali: si ignora e si conta in streaming (criteri 3-4).
- `Content-Length` entro il limite ma corpo più lungo: criterio 4.
- Richiesta senza corpo (`request.body` nullo): `undefined`, come oggi con `request.text()` vuoto.
- UTF-8 non valido entro il limite: decodifica con sostituzione dei caratteri non validi, come fa oggi `request.text()`; poi `JSON.parse` decide.
- Errore dello stream durante la lettura (connessione interrotta): si comporta come oggi un errore di `request.text()`.
- Servizio esterno non raggiungibile: non c'entra, la lettura del corpo non chiama servizi esterni. Sulle rotte con token il token si verifica prima di leggere il corpo, come oggi.
- Permessi insufficienti: invariati (l'ordine accesso → corpo nei gestori non cambia).

## Vincoli tecnici
- Lettura del corpo solo in `server/`, nessuna dipendenza nuova. Lettura con `request.body.getReader()` e `TextDecoder` (API standard dei Worker e di Node 22, usato nei test).
- `readJsonBody` segnala il corpo troppo grande con un errore dedicato (es. `RequestBodyTooLargeError`, esportato dallo stesso file); un unico punto in `respond` (`server/src/app.ts`) lo trasforma nel 413. Gli errori imprevisti restano 500 `unexpected`.
- Testo del codice `request-too-large`, uguale nell'app e nel sito:
  - it: «Il contenuto inviato è troppo grande: accorcialo e riprova.»
  - en: «The content you sent is too large: shorten it and try again.»
  - fr: «Le contenu envoyé est trop volumineux\u202F: raccourcissez-le et réessayez.» (spazio fine insecabile prima dei due punti)
  - de: «Der gesendete Inhalt ist zu groß: Kürze ihn und versuche es erneut.»
- App: voce `'request-too-large'` in `messages.serverErrors` e in `ERROR_KIND_BY_SERVER_CODE` (`src/services/serverApi.ts`).
- Sito: problema `'request-too-large'` in `TicketRequestProblem` (`site/src/api/disconnectionTickets.ts`) e `ProtestRequestProblem` (`site/src/api/protests.ts`), riconosciuto dal codice prima delle regole sugli stati; testo in `site.tickets.errors` e `site.protests.errors` (che servono anche il link YouTube), preso dalla stessa voce dell'app e non riscritto.
- ★ Regole in `shared/`, ricontrollate dal server: non si applica (è la lettura HTTP, solo nel server).
- ★ Testi in 4 lingue (it, en, fr, de): sì, un testo per `request-too-large` (sopra).
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno; nessun cambio di ruoli né di `run_worker_first`.
- ★ README da aggiornare: no (nessuna funzionalità visibile).

## Impatto sul codice esistente
- `server/src/http/readJsonBody.ts`: controllo di `Content-Length`, lettura in streaming con conteggio dei byte, errore dedicato.
- `server/src/app.ts`: in `respond`, l'errore dedicato diventa 413 `request-too-large` (registrato nei log).
- `server/src/http/jsonResponse.ts`: `request-too-large` in `ApiErrorCode`.
- `src/services/serverApi.ts`, `src/i18n/messages/{it,en,fr,de}.ts`: voce e testo per l'app e per i moduli del sito.
- `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`: riconoscimento del codice.
- `server/src/siteAuth/siteDiscordAuth.ts`, `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`: i `.catch(() => null)` dopo `readJsonBody` non devono inghiottire l'errore dedicato.
- Test nuovi: `server/test/readJsonBody.test.ts` (funzione), un caso d'API per il 413, un caso per l'app (`src/services/serverApi.test.ts`) e uno per ciascuna API del sito.
- `.claude/skills/nuovo-endpoint/SKILL.md`, punto 4: una riga sul 413 oltre il limite.

## Punti che leggono un corpo di richiesta (verificati nel codice, dicembre 2026)
- Tutte le rotte JSON passano da `readJsonBody`: equipaggi, gare, penalità, campionati, piste, auto, meteo, ticket, proteste (invio, YouTube, esito) e accesso al sito (`session`, `refresh`, `sign-out`).
- Nessun gestore chiama `request.text()`, `request.json()`, `request.arrayBuffer()`, `request.formData()` o `request.blob()` fuori da `readJsonBody`.
- Unico altro uso di `request.body`: il caricamento del video, passato in streaming a R2 (fuori ambito, sopra).

## Moduli e limiti del server (verificati nel codice, dicembre 2026)
Con un uso normale, l'unico modulo che può superare il limite del corpo è **«Aggiorna vetture»** (abbinamenti scelti a mano). `POST /cars/refresh` usa il limite di base di 2 KB. Ogni abbinamento pesa circa 60–80 byte (`officialId` e chiave BoP «gruppo|marca|modello»), quindi ne entrano circa 25–30. L'app non limita quanti se ne scelgono, e la regola condivisa ne accetta fino a 500. Da decidere dopo (limite dedicato sul server o limite nell'app).

Gli altri moduli restano entro i limiti, perché i loro campi sono limitati da `shared/` e quasi sempre anche nel modulo:
- Equipaggi (2 KB): nome 48, canale 120, ruolo 40 e un elemento per campionato; servirebbero circa 20 campionati per un solo equipaggio.
- Gare (64 KB), penalità (16 KB: motivazione 2000 e inglese 3000 caratteri), esito delle proteste (16 KB, motivazione 500), campionati (32 KB, auto come ID numerici), aggiorna piste (32 KB, circa 300 abbinamenti), meteo (8 KB, codici brevi per stint), esito dei ticket (2 KB, solo numeri), eliminazioni multiple (2 KB, circa 400 ID).
- Sito: ticket (2 KB, solo numeri), protesta (16 KB: descrizione 500 e curva 40, limitate nel modulo), accesso (4 KB, valori scritti dal sito).
- Link YouTube (2 KB): il campo non ha un limite di lunghezza, ma un indirizzo YouTube normale è molto più corto.

## Prova manuale (Niko)
In `npm run server:dev`, da terminale:
- `curl -i -X POST http://127.0.0.1:8787/public/discord/session -H "Content-Type: application/json" --data-binary @grande.json` con un file da 10 KB: 413 `request-too-large`.
- Lo stesso con `-H "Transfer-Encoding: chunked"` (senza `Content-Length`): 413.
- Con il sito in `site:dev:local`: accesso, invio di un ticket e di una protesta funzionano come prima.

## Domande aperte
- Nessuna.
