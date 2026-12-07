# Spec: limiti di frequenza e cache del referto

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, terza correzione di sicurezza (advisory privati). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano negli advisory.

## Obiettivo
Il server deve restare disponibile per tutta la lega anche quando riceve molte richieste in poco tempo. Oggi ogni richiesta con un token passa da una verifica verso Discord, e il referto PDF pubblico si rigenera a ogni richiesta. Aggiungiamo:
- **limiti di frequenza per IP** sulle rotte che verificano un token, sull'accesso al sito e sul referto PDF;
- **esiti negativi della verifica memorizzati** per qualche minuto;
- un **controllo della forma del token**, prima di chiamare Discord;
- una **cache del referto PDF** su R2, legata ai dati del referto, con `ETag`.

Le soglie sono pensate per una lega con poche decine di utenti: non devono disturbare l'uso normale durante una gara.

## Scelte tecniche (verificate nella documentazione di Cloudflare, dicembre 2026, piano Workers Free)
- **Limiti di frequenza**: binding Rate Limiting dei Worker (`ratelimits` in wrangler, stabile da settembre 2025).
  - Il conteggio è approssimato e separato per data center. Il periodo può essere solo di 10 o 60 s. Wrangler lo simula in locale.
  - La documentazione non lo limita a un piano e il listino dei Worker non lo fa pagare a parte: va confermato con la prima pubblicazione (vedi «Domande aperte»).
  - Scartate: le regole del WAF, che richiedono un dominio proprio (il sito è su `workers.dev`), e i Durable Object, troppo per questo uso.
- **Cache del referto**: R2, che funziona su `workers.dev`, è uguale in tutti i data center e ha una quota gratuita più che sufficiente. Più `ETag` e `If-None-Match`.
  - Scartata la Cache API: per la documentazione funziona solo sui domini personalizzati, e `cache.delete` cancella solo nel data center locale.

## Fuori ambito
- Limiti sulle rotte pubbliche che non verificano un token: `/health`, `/public/races`, `/public/races/:id`, `/public/disconnection-tickets/availability`. Si possono aggiungere più avanti.
- Dominio personalizzato del sito e regole del WAF (backlog «Pubblicazione del sito»).
- Limiti già esistenti per persona (3 ticket aperti, 10 proteste in 24 ore): restano come sono.
- Grafica e contenuto del referto, lingue del PDF (oggi italiano e inglese).
- Memorie già esistenti delle verifiche riuscite (5 minuti nell'app, 1 minuto sul sito, ruoli letti dal bot): durate invariate.
- Limite di 10 ms di CPU del piano Free per la generazione del PDF: la cache lo alleggerisce, ma non è un obiettivo misurato qui.

## User story
- Come Direttore Gara, Commissario o Organizzazione voglio che app e server rispondano anche se qualcuno manda moltissime richieste, per non restare bloccato durante una gara.
- Come pilota sul sito voglio aprire subito il referto di gara, sempre aggiornato con le ultime penalità, e capire cosa fare se ho fatto troppe richieste.

## Criteri di accettazione

### Limiti di frequenza
1. Il server ha tre limiti, ciascuno con il suo binding e il suo `namespace_id`, uguali in `server/wrangler.jsonc` e `server/wrangler.local.jsonc`. Ogni limite conta le richieste **per IP** (`CF-Connecting-IP`), a finestre di 60 secondi:

   | Gruppo | Binding | `namespace_id` | Soglia | Rotte |
   | --- | --- | --- | --- | --- |
   | Rotte con token | `RATE_LIMIT_TOKEN_ROUTES` | `1001` | 120 | Tutte quelle non elencate negli altri gruppi: endpoint dell'app, `/public/discord/me`, ticket e proteste del sito, e qualsiasi rotta nuova |
   | Accesso al sito | `RATE_LIMIT_SITE_SIGN_IN` | `1002` | 10 | `POST /public/discord/session`, `/public/discord/refresh`, `/public/discord/sign-out` |
   | Referto PDF | `RATE_LIMIT_RACE_REPORT` | `1003` | 20 | `GET /public/races/:id/report.pdf` |
   | Nessun limite | — | — | — | `/health`, `/public/races`, `/public/races/:id`, `/public/disconnection-tickets/availability` |

2. Il gruppo si decide in un unico punto (`server/src/app.ts` o un modulo accanto), **prima** di instradare la richiesta e prima di verificare il token: una richiesta oltre la soglia non arriva a Discord. Una rotta che non è in nessun elenco appartiene al gruppo «Rotte con token».
3. Dato un IP che ha superato la soglia di un gruppo, quando manda un'altra richiesta di quel gruppo, allora riceve **429** con `Retry-After: 60` e:
   - per le rotte JSON: corpo `{ "error": { "code": "too-many-requests" } }` (`Cache-Control: no-store`, come gli altri errori);
   - per il referto PDF: una piccola pagina HTML (`text/html; charset=utf-8`, `Cache-Control: no-store`) con il messaggio nella lingua di `?lang` (`it`, `en`, `fr`, `de`; italiano se manca o non è valida). I testi stanno in una piccola tabella del server accanto al gestore del referto, perché il PDF ha solo italiano e inglese.
4. Gli altri gruppi dello stesso IP non sono toccati. Esempio: chi supera il limite del referto può ancora usare ticket e proteste.
5. Se il binding non c'è (test, ambienti senza configurazione) non si applica nessun limite. Se `limit()` dà errore, la richiesta **passa** e nei log resta un avviso, senza IP né token. Senza `CF-Connecting-IP` si usa un'unica chiave comune.
6. Il 429 finisce nei log come gli altri errori (`logErrorResponse`), senza token.

### Codice d'errore nell'app e nel sito
7. Il codice `too-many-requests` è in `ApiErrorCode` (`server/src/http/jsonResponse.ts`).
8. **App**: `ERROR_KIND_BY_SERVER_CODE['too-many-requests']` porta a un nuovo testo in `messages.serverErrors`. Non ci sono nuovi tentativi automatici: i controlli periodici (ticket ogni 10 s) riprovano da soli al giro successivo.
9. **Sito**: ticket, proteste e accesso riconoscono `too-many-requests` **dal codice nel corpo** e mostrano lo stesso testo.
   - Un 429 vale «troppi ticket» o «troppe proteste» solo con il codice `too-many-tickets` o `too-many-protests`, non più per il solo stato.
   - Durante il rinnovo automatico dell'accesso, `too-many-requests` non fa uscire l'utente: si comporta come `discord-unavailable` (resta entrato, si riprova più tardi).
10. Testo, uguale per app e sito:
    - it: «Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.»
    - en: «Too many requests from this network in a short time: wait a minute and try again.»
    - fr: «Trop de requêtes en peu de temps depuis ce réseau : attendez une minute et réessayez.» (spazio fine insecabile prima di `:`)
    - de: «Zu viele Anfragen aus diesem Netzwerk in kurzer Zeit: Warte eine Minute und versuche es erneut.»

### Forma del token ed esiti negativi
11. Prima di qualsiasi chiamata a Discord, un token Bearer di forma non valida riceve subito 401 con il codice di oggi: `not-signed-in` per l'app, `invalid-grant` per il sito. La forma valida è da 1 a 200 caratteri, solo lettere ASCII, cifre e `. _ - ~ + / =`. La regola sta nel server (`server/src/auth/`): app e sito ricevono il token da Discord e non hanno nulla da controllare.
12. `lookupGuildMember`, usato sia dall'app sia dal sito, memorizza anche gli esiti negativi:
    - `invalid-token` (401 di Discord, oppure token di un'altra applicazione o senza gli scope): **5 minuti**;
    - `not-member`: **1 minuto**;
    - `unavailable`: **mai**.

    La chiave è l'hash SHA-256 del token, più l'applicazione e il server Discord: il token in chiaro non resta in memoria. Al massimo 500 voci, poi la memoria si svuota. Si svuota anche con le funzioni `clear…ForTests` già usate dai test.
13. Dato un token appena rifiutato, quando arriva di nuovo entro la durata, allora la risposta è la stessa (401 o 403) senza nessuna chiamata a Discord.

### Cache del referto PDF
14. Il referto si salva nel bucket R2 `race-control-reports` (binding `RACE_REPORTS`; in locale `race-control-reports-local`, simulato da wrangler), con il nome `<id gara>/<lingua del referto>/<impronta>.pdf`. Francese e tedesco usano il file inglese, come oggi il PDF.
15. L'**impronta** è lo SHA-256 di una serializzazione stabile del modello del referto già costruito (l'uscita di `buildRaceReport`, nella lingua del referto), più la costante `REPORT_LAYOUT_VERSION`. Qualsiasi modifica di gara, risultati, penalità (anche le traduzioni), cambi pilota, equipaggi, vetture o testi fissi cambia l'impronta. La costante si aumenta quando cambia la grafica in `raceReportPdf.ts`.
16. Flusso di `GET /public/races/:id/report.pdf`, dopo il limite di frequenza:
    1. gara inesistente: 404 come oggi;
    2. si calcola l'impronta. Se `If-None-Match` contiene `"<impronta>"`, si risponde **304** con lo stesso `ETag`, senza leggere R2 e senza generare il PDF;
    3. se il file è in R2, si serve da lì (`X-Report-Cache: hit`);
    4. altrimenti si genera, si salva in R2 e si serve (`X-Report-Cache: miss`).
17. Le risposte 200 e 304 hanno `ETag: "<impronta>"` e `Cache-Control: public, no-cache`, al posto di `max-age=60`. Restano `Content-Type` e `Content-Disposition` di oggi.
18. **Test richiesto**: dato un referto già servito (e salvato in R2), quando si modifica una penalità con `PUT /races/:id/penalties/:id`, allora la richiesta dopo restituisce un PDF diverso con un `ETag` diverso, e la richiesta con il vecchio `If-None-Match` riceve 200, non 304. Lo stesso dopo la modifica dei risultati con `PUT /races/:id`.
19. Se il binding `RACE_REPORTS` manca, o R2 dà errore in lettura o scrittura, il PDF si genera e si serve come oggi (200, con `ETag`), e nei log resta un avviso. La cache non impedisce mai di leggere il referto.
20. Un test fotografa l'impronta di un referto di esempio: se cambia l'uscita del PDF ma non `REPORT_LAYOUT_VERSION`, il test lo segnala.
21. Le versioni vecchie si cancellano con una regola di scadenza di 30 giorni sul bucket, impostata da Niko: nessun codice di pulizia.

### Test e matrice degli accessi
22. Chi può chiamare ogni rotta non cambia: la matrice degli accessi (`server/test/accessMatrix.test.ts`) resta valida senza modifiche.
23. Test nuovi sul catalogo delle rotte (`server/test/support/routeCatalog.ts`):
    - ogni rotta del catalogo ha il gruppo di limite atteso, come nella tabella del criterio 1;
    - con un contatore finto che risponde sempre «superato», ogni rotta limitata risponde 429 (JSON `too-many-requests`, oppure la pagina HTML per il referto) **senza chiamare Discord**;
    - le rotte senza limite rispondono come oggi.
24. **Unico test esistente da cambiare, per decisione di Niko**: `server/test/localWranglerConfig.test.ts`, elenco dei bucket R2 locali, da `['PROTEST_VIDEOS']` a `['PROTEST_VIDEOS', 'RACE_REPORTS']`. Nessun altro test esistente si modifica. Se ne fallisse un altro, si segnala.

## Casi limite ed errori
- **Più persone dietro lo stesso IP** (casa, rete mobile): le soglie hanno margine per circa tre persone con due schede del sito o dell'app aperte.
- **Conteggio approssimato**: qualche richiesta oltre la soglia può passare prima che il contatore si aggiorni. È accettato.
- **Token mancante**: invariato, 401 come oggi (dopo il controllo del limite).
- **Discord non raggiungibile**: invariato (503 `discord-unavailable`), e non si memorizza.
- **Un pilota entra nel server Discord dopo un rifiuto**: può accedere al più entro 1 minuto.
- **Penalità tradotta da Workers AI dopo il salvataggio**: la traduzione fa parte del modello, quindi il referto in inglese cambia impronta da solo.
- **Lingua non valida in `?lang`**: referto in italiano (come oggi), pagina 429 in italiano.
- **`If-None-Match` con più valori o con `W/`**: 304 se uno dei valori, tolto `W/`, è uguale all'impronta.
- **R2 pieno o lento**: vale il criterio 19.

## Vincoli tecnici
- Nessuna dipendenza nuova: `crypto.subtle` per gli hash, binding di Cloudflare. Interfacce minime nel server (`RateLimiter`, `ReportBucket`) per usare finti in memoria nei test, come `VideoBucket`.
- Il codice che fa da contatore non tiene stato proprio: il conteggio è di Cloudflare.
- Wrangler ≥ 4.36 per i binding `ratelimits` (oggi 4.162).
- ★ Regole in `shared/`, ricontrollate dal server: no. Sono regole del solo server (forma del token, limiti, cache), e app e sito non le applicano.
- ★ Testi in 4 lingue (it, en, fr, de): sì, `messages.serverErrors` e i testi d'errore del sito in `src/i18n/messages/`. La pagina 429 del referto ha i suoi testi nel server, perché la genera il server.
- ★ Schema del database: migrazione nuova? No.
- ★ Endpoint nuovi: nessuno. Cambiano le risposte di tutte le rotte che passano dal Worker (429 possibile) e del referto (ETag, 304, `X-Report-Cache`). `run_worker_first` invariato. Si segue comunque la checklist di `/nuovo-endpoint` per errori in 4 lingue, catalogo delle rotte e test.
- ★ README da aggiornare: sì. Messaggio «troppe richieste» per piloti e ufficiali; referto sempre aggiornato; per gli amministratori, bucket e regola di scadenza.

## Impatto sul codice esistente
- `server/wrangler.jsonc`, `server/wrangler.local.jsonc`: `ratelimits` (3) e il bucket `RACE_REPORTS`.
- `server/src/env.ts`: binding facoltativi `RATE_LIMIT_*` e `RACE_REPORTS`.
- `server/src/app.ts` e un modulo nuovo per gruppi e limite (es. `server/src/http/rateLimit.ts`).
- `server/src/http/jsonResponse.ts`: `too-many-requests`, intestazioni del PDF.
- `server/src/auth/authorizeRequest.ts`, `server/src/siteAuth/siteDiscordAuth.ts`: controllo della forma (modulo nuovo in `server/src/auth/`).
- `server/src/discord/guildMemberLookup.ts`: memoria degli esiti negativi.
- `server/src/public/publicRaceHandlers.ts` e un modulo nuovo in `server/src/reports/` per impronta e cache.
- `src/services/serverApi.ts`, `src/i18n/messages/{it,en,fr,de}.ts`.
- `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`, accesso al sito (`site/src/auth/`, `shared/siteAuth.ts` per il codice d'errore dell'accesso).
- Test: `server/test/` (nuovi file e `localWranglerConfig.test.ts`, criterio 24), test del sito e dell'app per il nuovo codice.
- Documenti: `README.md`, `docs/architettura.md` (sezioni Server e Dati), `docs/plans/setup-workflow.md` (Fase 9).

## Prova manuale (Niko)
In locale, con `npm run server:dev` (e `npm run seed:local`). I comandi esatti sono nel piano.
1. 125 richieste a `/crews` con un token di forma non valida: 120 risposte 401, poi 429 `too-many-requests` con `Retry-After: 60`. Dopo un minuto, di nuovo 401.
2. 12 `POST /public/discord/sign-out`: 10 risposte 204, poi 429.
3. Referto di una gara conclusa: `miss`, poi `hit` con lo stesso `ETag`, poi 304 con `If-None-Match`. Modificare una penalità in `desktop:dev:local` e riaprire il referto in `site:dev:local`: PDF aggiornato, `ETag` nuovo, `miss`.
4. 25 richieste al referto: dopo circa 20, la pagina HTML 429 nella lingua di `?lang`.
5. Uso normale di app e sito per qualche minuto: nessun 429.

Dopo la pubblicazione (skill `/rilascio`, solo su richiesta di Niko):
1. Prima del deploy: Niko crea il bucket `race-control-reports` con la regola di scadenza di 30 giorni.
2. Deploy. Se Cloudflare rifiuta i binding `ratelimits` sul piano Free, si toglie solo il limite di frequenza, si pubblica il resto e lo si annota nel backlog.
3. Referto: `miss`, poi `hit`, poi 304. Limite: 125 richieste a `/crews` con un token di forma non valida dal PC di Niko, 429 intorno alla 120ª. `npx wrangler tail` mostra i 429.

## Domande aperte
- Disponibilità dei binding `ratelimits` sul piano Workers Free: la documentazione non la esclude, ma non lo dice. Si verifica con la prima pubblicazione (vedi sopra).
