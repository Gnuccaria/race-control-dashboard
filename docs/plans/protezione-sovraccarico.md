# Piano: limiti di frequenza e cache del referto

Spec: `docs/specs/protezione-sovraccarico.md`. Fase 9 di `docs/plans/setup-workflow.md`, terza correzione.

Un task = un branch = una PR (skill `/task`). Sono task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «limiti di frequenza sulle rotte con token», «cache del referto legata ai dati».

Ordine: 1 e 2 sono indipendenti; 3 usa il codice d'errore del task 2; 4 viene dopo 3 (limite prima della cache, pagina 429 del referto già pronta).

## Task

- [x] **1 · Forma del token ed esiti negativi in memoria**
  - Obiettivo: criteri 11–13 della spec. Un token di forma non valida riceve 401 senza chiamate a Discord; `invalid-token` resta in memoria 5 minuti, `not-member` 1 minuto, `unavailable` mai.
  - File:
    - nuovo modulo in `server/src/auth/` (es. `bearerTokenShape.ts`) con la funzione pura `isPlausibleBearerToken(token)`: da 1 a 200 caratteri, `/^[A-Za-z0-9._~+/=-]+$/`;
    - `server/src/auth/authorizeRequest.ts` (`readBearerToken` o `authorizeRequest`): forma non valida → 401 `not-signed-in` prima di `checkMembership`;
    - `server/src/siteAuth/siteDiscordAuth.ts` (`readBearerToken`, usato da `authorizeSiteMember` e `getProfile`): forma non valida → 401 `invalid-grant`;
    - `server/src/discord/guildMemberLookup.ts`: memoria degli esiti negativi in `lookupGuildMember`. Chiave `applicationId:guildId:hashToken(token)`, massimo 500 voci, svuotata anche da `clearMemberRolesForTests`, che i test chiamano già.
  - Test (nuovi, in `server/test/`):
    - tabella della forma: accettati un token tipo Discord di 30 caratteri e i token finti dei test (`site-member`, `scaduto`); rifiutati vuoto, 201 caratteri, spazi, `!`, caratteri non ASCII;
    - app e sito: token di forma non valida → 401 con il codice giusto e **nessuna** chiamata al Discord finto;
    - due richieste con lo stesso token rifiutato (401 di Discord, e token di un'altra applicazione) → una sola serie di chiamate a Discord; dopo 5 minuti (orologio finto di vitest) Discord si interroga di nuovo;
    - `not-member` → memorizzato 1 minuto, poi di nuovo interrogato;
    - `unavailable` → la richiesta dopo interroga di nuovo Discord.
  - README, sezione «Accesso e ruoli», per gli amministratori: dopo aver assegnato un ruolo nel server Discord (o dopo che un pilota è entrato nel server), l'accesso alla parte corrispondente può richiedere fino a 1 minuto. I ruoli letti dal bot restano in memoria 1 minuto, e un rifiuto per «non membro» anche.
  - Verifica: test nuovi prima rossi, poi verdi; `npm run check` verde; nessun test esistente modificato.
  - **Test esistente cambiato per decisione di Niko**: in `server/test/guildMemberLookup.test.ts` l'asserzione `not-member` con il token `access-1` è spostata in fondo al suo test, perché il rifiuto in memoria coprirebbe i due casi `unavailable` successivi con lo stesso token. Asserzioni e Discord finto invariati.
  - Dipende da: niente.

- [x] **2 · Codice `too-many-requests` nell'app e nel sito**
  - Obiettivo: criteri 7–10. App e sito mostrano il nuovo testo per `too-many-requests`. Il sito legge «troppi ticket» e «troppe proteste» dal codice, non dal solo 429.
  - File:
    - `server/src/http/jsonResponse.ts`: `too-many-requests` in `ApiErrorCode`;
    - `src/services/serverApi.ts`: voce in `ERROR_KIND_BY_SERVER_CODE`;
    - `src/i18n/messages/{it,en,fr,de}.ts`: `serverErrors['too-many-requests']` e il testo nelle sezioni d'errore del sito (ticket, proteste, accesso), con il testo della spec (in francese lo spazio fine insecabile prima di `:`);
    - `site/src/api/disconnectionTickets.ts` e `site/src/api/protests.ts`: problema `too-many-requests` dal codice; `too-many-tickets` e `too-many-protests` solo dal loro codice;
    - accesso al sito (`shared/siteAuth.ts` per `SiteAuthErrorCode`, `site/src/auth/siteAuthApi.ts`, `site/src/auth/siteAuthStore.ts`): `too-many-requests` mostrato all'accesso; durante il rinnovo trattato come `discord-unavailable` (resta entrato).
  - Test:
    - app: `too-many-requests` → il nuovo testo (test esistenti di `serverApi` come modello, senza modificarli);
    - sito, ticket e proteste: 429 con `too-many-requests` → nuovo problema; 429 con `too-many-tickets`/`too-many-protests` → come oggi; 429 senza codice → `unavailable`;
    - sito, rinnovo: `too-many-requests` non fa uscire, i token restano;
    - le 4 lingue hanno la chiave (il controllo dei tipi su `Messages` lo garantisce).
  - README: frase nella parte su ticket e proteste e in quella dell'app sul messaggio «troppe richieste».
  - Verifica: test prima rossi, poi verdi; `npm run check` e `npm run site:build` verdi.
  - Dipende da: niente.

- [x] **3 · Limiti di frequenza nel server**
  - Obiettivo: criteri 1–6, 22–23. Quattro limiti per IP: tre applicati prima di instradare, uno sulle sole verifiche che chiamano Discord. 429 JSON, o pagina HTML per il referto. Se il limitatore manca o dà errore, la richiesta passa. La chiave è solo `CF-Connecting-IP`.
  - File:
    - `server/wrangler.jsonc` e `server/wrangler.local.jsonc`: `ratelimits` con `RATE_LIMIT_TOKEN_ROUTES` (1001, 1200/60 s), `RATE_LIMIT_SITE_SIGN_IN` (1002, 10/60 s), `RATE_LIMIT_RACE_REPORT` (1003, 20/60 s), `RATE_LIMIT_DISCORD_CHECKS` (1004, 60/60 s), identici nei due file;
    - `server/src/discord/guildMemberLookup.ts`: in `lookupGuildMember`, dopo le memorie (esiti riusciti di chi la chiama ed esiti negativi del task 1) e prima di `checkTokenApplication`, il controllo di `RATE_LIMIT_DISCORD_CHECKS`. Limitatore e IP arrivano da chi la chiama: `checkDiscordMembership` (app, tramite `checkMembershipWithDiscord` in `authorizeRequest.ts`) e `fetchSiteMember` (sito). Nuovo esito `rate-limited`, tradotto in 429 `too-many-requests` da `authorizeRequest` e dall'accesso al sito; non si memorizza;
    - `server/src/env.ts`: binding facoltativi con un'interfaccia minima `RateLimiter { limit(options: { key: string }): Promise<{ success: boolean }> }`;
    - nuovo `server/src/http/rateLimit.ts`: `rateLimitGroupOf(method, pathname)` (elenchi «accesso al sito», «referto», «nessun limite»; tutto il resto è «rotte con token») e `checkRateLimit(request, env)`, che restituisce `null` oppure la risposta 429; `try/catch` attorno a `limit()` con avviso nei log;
    - `server/src/app.ts`: in `handleRequest`, prima di `route`, il controllo del limite;
    - pagina 429 del referto: testi in 4 lingue nel server, accanto a `server/src/public/publicRaceHandlers.ts`, lingua da `?lang` (italiano se manca o non è valida), `Retry-After: 60`, `Cache-Control: no-store`.
  - Test (nuovi, con un limitatore finto in memoria nell'`Env` dei test):
    - catalogo: per ogni rotta di `server/test/support/routeCatalog.ts` il gruppo atteso (tabella della spec); un percorso inventato → «rotte con token»;
    - con il limitatore finto «sempre superato»: ogni rotta limitata → 429 (`too-many-requests` con `Retry-After: 60`, o pagina HTML per il referto) e il Discord finto mai chiamato; le rotte senza limite rispondono come oggi;
    - con il limitatore finto che conta: 1200 richieste ok, la 1201ª 429; un altro IP non è toccato; un altro gruppo dello stesso IP non è toccato;
    - **chiave del limite** (criterio 5): con `CF-Connecting-IP` fisso, aggiungere o cambiare `X-Forwarded-For` (anche con più indirizzi), `X-Real-IP`, `True-Client-IP` o `Forwarded` non cambia la chiave registrata dal limitatore finto, e le richieste continuano a sommarsi sullo stesso contatore; senza `CF-Connecting-IP` ma con quelle intestazioni la chiave è quella comune;
    - quarto limite, con il Discord finto: 60 token diversi di forma valida non in memoria → 60 verifiche; il 61° → 429 `too-many-requests` senza chiamate a Discord, sia per l'app sia per il sito; un token già in memoria (riuscito o rifiutato) risponde come prima senza consumare il limite; `RATE_LIMIT_DISCORD_CHECKS` assente o in errore → la verifica parte;
    - binding assente → nessun limite; `limit()` che lancia un errore → la richiesta passa;
    - pagina HTML del referto nelle 4 lingue e in italiano senza `?lang`;
    - `localWranglerConfig.test.ts` resta verde senza modifiche (i `ratelimits` non toccano i bucket); aggiungere un test nuovo: `ratelimits` uguali nei due file.
  - Seguire la checklist di `/nuovo-endpoint` per errori, catalogo e test.
  - README e `docs/architettura.md` (sezione Server): i limiti e le soglie.
  - Verifica: test prima rossi, poi verdi; `npm run check` verde; prove locali 1, 1b, 2 e 4 (comandi sotto).
  - Dipende da: task 2.

- [ ] **4 · Cache del referto su R2 con ETag**
  - Obiettivo: criteri 14–21 e 24. Impronta dei dati, 304 con `If-None-Match`, `hit`/`miss` da R2, PDF sempre servito anche senza R2.
  - File:
    - `server/wrangler.jsonc`: bucket `race-control-reports`, binding `RACE_REPORTS`; `server/wrangler.local.jsonc`: `race-control-reports-local`, senza `remote`;
    - `server/src/env.ts`: `RACE_REPORTS?: ReportBucket` (interfaccia minima get/put, come `VideoBucket`);
    - nuovo modulo in `server/src/reports/` (es. `raceReportCache.ts`): `REPORT_LAYOUT_VERSION`, `raceReportFingerprint(report)` (serializzazione stabile del modello di `buildRaceReport`, con le `Map` convertite in elenchi ordinati, poi SHA-256), lettura e scrittura in R2 con `try/catch` e avviso nei log;
    - `server/src/public/publicRaceHandlers.ts` (`getRaceReport`): flusso del criterio 16;
    - `server/src/http/jsonResponse.ts` (`publicPdfResponse`) e risposta 304: `ETag`, `Cache-Control: public, no-cache`, `X-Report-Cache`.
  - Test (nuovi, con un bucket in memoria):
    - prima richiesta `miss` e file in R2, seconda `hit` con lo stesso `ETag`; `If-None-Match` uguale → 304 senza letture da R2; con `W/` e con più valori → 304;
    - **criterio 18**: dopo `PUT /races/:id/penalties/:id` il PDF è diverso, l'`ETag` è nuovo e il vecchio `If-None-Match` riceve 200; lo stesso dopo `PUT /races/:id` con risultati diversi;
    - `?lang=fr` e `?lang=en` → stesso file e stesso `ETag`; `it` ed `en` → file diversi;
    - bucket assente, `get` o `put` che lanciano un errore → 200 con il PDF;
    - impronta fotografata di un referto di esempio (criterio 20), con il commento «se cambia la grafica, aumenta `REPORT_LAYOUT_VERSION`»;
    - gara inesistente → 404 come oggi.
  - **Test esistente da cambiare per decisione di Niko** (criterio 24): in `server/test/localWranglerConfig.test.ts` l'elenco dei bucket locali diventa `['PROTEST_VIDEOS', 'RACE_REPORTS']`. Nessun altro test esistente si modifica.
  - README (referto sempre aggiornato; per gli amministratori, bucket e regola di scadenza) e `docs/architettura.md` (sezione Dati, R2).
  - Chiusura: spuntare in `docs/plans/setup-workflow.md`, Fase 9, la casella «Limiti di frequenza e cache del referto», nello stesso commit dell'implementazione.
  - Verifica: test prima rossi, poi verdi; `npm run check` verde; prova locale 3 della spec.
  - Dipende da: task 3.

## Comandi per la prova in locale (Niko)

Con `npm run server:dev` avviato (e `npm run seed:local`). Il token `!!!` ha una forma non valida: il server risponde senza chiamare Discord.

Prova 1, limite sulle rotte con token (attese circa 1200 risposte 401, poi 429). Le richieste partono 20 alla volta, così le 1205 stanno tutte nella stessa finestra di 60 s anche verso il server online:

```bash
seq 1 1205 | xargs -P 20 -I{} curl -s -o /dev/null -w "%{http_code}\n" -H 'Authorization: Bearer !!!' http://127.0.0.1:8787/crews | sort | uniq -c
```

Prova 1b, limite delle verifiche verso Discord, dopo un minuto di pausa dalla prova 1. Sono token di forma valida, tutti diversi e inventati: attese 60 risposte 401, poi 429. Le prime 60 chiamano davvero Discord, una ciascuna:

```bash
for i in $(seq 1 65); do curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer prova-locale-$i-abcdefghijklmnop" http://127.0.0.1:8787/crews; done | sort | uniq -c
```

Prova 2, limite sull'accesso al sito (attese 10 risposte 204, poi 429):

```bash
for i in $(seq 1 12); do curl -s -o /dev/null -w "%{http_code}\n" -X POST -H 'Content-Type: application/json' -d '{"refreshToken":"prova-locale"}' http://127.0.0.1:8787/public/discord/sign-out; done | sort | uniq -c
```

Prova 3, cache del referto (sostituire `1` con l'id di una gara conclusa del seed). Due volte, prima `miss` poi `hit`:

```bash
curl -s -D - -o /dev/null "http://127.0.0.1:8787/public/races/1/report.pdf?lang=it" | grep -i -E "^(etag|x-report-cache|cache-control)"
```

Con l'`ETag` letto sopra (atteso 304):

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H 'If-None-Match: "<impronta>"' "http://127.0.0.1:8787/public/races/1/report.pdf?lang=it"
```

Poi modificare una penalità della gara in `npm run desktop:dev:local` e ripetere i due comandi: `ETag` nuovo, `miss`, e 200 con il vecchio `If-None-Match`.

Prova 4, limite sul referto (attese circa 20 risposte 200, poi 429; aprire l'indirizzo nel browser per vedere la pagina in francese):

```bash
for i in $(seq 1 25); do curl -s -o /dev/null -w "%{http_code}\n" "http://127.0.0.1:8787/public/races/1/report.pdf?lang=fr"; done | sort | uniq -c
```

## Dopo la pubblicazione (con `/rilascio`, solo su richiesta di Niko)
1. Prima del deploy, Niko crea il bucket e la regola di scadenza: dashboard di Cloudflare (R2 → `race-control-reports` → Settings → Object lifecycle rules, «elimina dopo 30 giorni»), oppure i comandi `wrangler r2 bucket create race-control-reports` e `wrangler r2 bucket lifecycle add race-control-reports …`, che l'agente prepara e Niko esegue. Agiscono online, quindi chiedono conferma.
2. Deploy. Se i binding `ratelimits` vengono rifiutati sul piano Free: togliere solo i `ratelimits` da `wrangler.jsonc` con una PR, pubblicare il resto e annotare nel backlog.
3. Le prove 1, 3 e 4 sull'indirizzo `workers.dev` dal PC di Niko, con `npx wrangler tail` aperto: i 429 compaiono nei log con il loro codice. Sono richieste che non toccano dati.
4. Una sessione normale di app e sito: nessun 429.
