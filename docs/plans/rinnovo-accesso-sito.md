# Piano: rinnovo dell'accesso al sito

Spec: `docs/specs/rinnovo-accesso-sito.md`. Fase 9 di `docs/plans/setup-workflow.md`, quinta correzione (advisory privato) insieme alla voce del backlog «Rinnovo non disponibile durante l'uso».

Un task = un branch = una PR (skill `/task`). È un lavoro di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «un solo rinnovo dell'accesso al sito alla volta».

I test segnati «SOSPETTO» e quelli dell'apertura indicati nella spec (criteri 7, 14, 15, 17) si cambiano per decisione di Niko: prima devono **fallire** con il codice di oggi, poi passare. Gli altri test esistenti non si toccano.

**Prove manuali**: si fanno sul sito online con l'account di Niko, quindi solo dopo la pubblicazione del sito (su richiesta di Niko, skill `/rilascio`). Conviene farle tutte insieme dopo il task 3 (prove 1–6 della spec: 1, 2 e 5 verificano il task 1, 3 il task 2, 4 e 6 il task 3). Prima di allora la verifica di ogni task sono i test automatici.

## Task

- [x] **1 · Un solo rinnovo alla volta, nella scheda e tra schede**
  - Obiettivo: criteri 1–7 della spec.
  - File:
    - `site/src/auth/siteAuthStore.ts`: una funzione di rinnovo condivisa (es. `renewSession(tokens)`) usata sia da `restoreSiteSession` sia da `getFreshSiteAccessToken`. Promessa a livello di modulo, liberata a fine rinnovo (`finally`). Dentro, se c'è `navigator.locks`, `navigator.locks.request(NOME_BLOCCO, …)`; nel blocco si rileggono i token: token di rinnovo diverso → si usano quelli salvati senza richiesta; token assenti → uscito senza messaggio; altrimenti `refreshSiteSession` con un `AbortController` e un tempo massimo di 15 s (costante con nome parlante), e salvataggio prima di lasciare il blocco. Scaduto il tempo, la richiesta si interrompe e il blocco si libera. Senza `navigator.locks`, o se `request` dà errore, rinnovo senza blocco. Gli esiti del rinnovo (cosa succede ai token e allo stato) restano **quelli di oggi**: cambiano nel task 2.
    - `site/src/auth/siteAuthApi.ts`: `refreshSiteSession(refreshToken, signal?)`, con il `signal` passato a `fetch` da `callSiteAuth`; la richiesta interrotta finisce nel `catch` di oggi (`discord-unavailable`).
    - `site/src/auth/siteAuthStore.test.ts`: un `navigator.locks` finto (serializza le richieste con lo stesso nome; si toglie in `afterEach`).
  - Test:
    - il test «SOSPETTO» «due richieste insieme con il token in scadenza» diventa «una sola richiesta di rinnovo, entrambe ricevono il nuovo token» (commento «SOSPETTO» tolto); deve fallire prima;
    - tre richieste insieme: un solo `refresh`, stesso esito per tutte;
    - apertura (`restoreSiteSession` con token sotto il giorno) e richiesta contemporanee: un solo `refresh`;
    - blocco finto che, prima di eseguire, scrive in `localStorage` token rinnovati «da un'altra scheda»: nessun `refresh`, si riceve il token dell'altra scheda;
    - blocco finto che, prima di eseguire, cancella i token: nessun `refresh`, `null`, uscito senza messaggio;
    - la richiesta `refresh` parte mentre il blocco è tenuto e i nuovi token sono salvati prima di lasciarlo;
    - senza `navigator.locks`: due richieste insieme → un solo `refresh`;
    - `navigator.locks.request` che rifiuta: un solo `refresh`, esito normale;
    - dopo un rinnovo finito, un token di nuovo in scadenza avvia un rinnovo nuovo (la promessa si è liberata);
    - tempo massimo (criterio 6), con i timer finti e una risposta di `refresh` che non arriva mai ma rifiuta quando il `signal` viene interrotto: a 14 999 ms la richiesta è ancora aperta e il blocco tenuto; a 15 000 ms il `signal` risulta interrotto, il blocco si libera (un secondo rinnovo in attesa del blocco parte subito) e l'esito è quello di `discord-unavailable` (token conservati; lo stato segue le regole di oggi, che cambiano nel task 2);
    - lo stesso tempo massimo senza `navigator.locks`.
  - Fuori dal task: esiti passeggeri, nuova funzione per il token, pagine e moduli.
  - Verifica: test nuovi e cambiati prima rossi (almeno il «SOSPETTO» e quelli del blocco), poi verdi con `npx vitest run site/src/auth/siteAuthStore.test.ts`; `npx vitest run site/src/auth/siteAuthTooManyRequests.test.ts` invariato e verde; `npm run check` verde; `npm run site:build` verde.
  - Dipende da: niente.

- [x] **2 · Rinnovo passeggero: si resta entrati (store)**
  - Obiettivo: criteri 8–12 e 14–17 della spec, nello store.
  - File:
    - `site/src/auth/siteAuthStore.ts`:
      - esito del rinnovo che distingue riuscito, rifiutato, `not-guild-member` e passeggero; con il passeggero lo stato **non** cambia durante l'uso;
      - nuova funzione esportata (es. `getSiteAccessToken()`) con l'esito `ready` / `signed-out` / `unavailable` (con `problem: 'too-many-requests' | 'unavailable'`) e la regola del token non ancora scaduto (criterio 10);
      - pausa di 60 s dopo un rinnovo passeggero non riuscito (costante con nome parlante), durante la quale non si chiama il server (criterio 11);
      - `getFreshSiteAccessToken()` diventa un involucro della nuova funzione (`ready` → token, altrimenti `null`), con la firma di oggi;
      - `restoreSiteSession`: con rinnovo passeggero e token di accesso valido, profilo con `fetchProfileWithRetry` e ingresso; con `invalid-grant` o altro errore del profilo, uscito con l'errore del rinnovo, senza secondo rinnovo (criterio 16).
    - `site/src/auth/siteAuthStore.test.ts`, `site/src/auth/siteAuthTooManyRequests.test.ts`.
  - Test:
    - cambiati per decisione di Niko (prima rossi): «rinnovo non disponibile: null e uscito…» (SOSPETTO) → token valido: `getFreshSiteAccessToken` dà il vecchio token, stato «entrato», token invariati; «rinnovo prima di una richiesta con too-many-requests» (criterio 15) → stesso comportamento; «rinnovo non disponibile all'apertura» e «rinnovo all'apertura con too-many-requests» → token valido: lettura del profilo ed «entrato» (criterio 17);
    - nuovi su `getSiteAccessToken`: non entrato → `signed-out` senza richieste; token lontano → `ready` senza richieste; rinnovo riuscito → `ready` col nuovo; rifiutato → `signed-out`, token cancellati; passeggero con token valido → `ready` col vecchio; passeggero con token scaduto → `unavailable` con `problem` `unavailable` (per `discord-unavailable`, rete assente, `server-outdated`, `unexpected`) e `too-many-requests` (per quel codice), stato «entrato», token invariati;
    - tempo massimo scaduto durante l'uso: esito passeggero (con token valido `ready` col vecchio, con token scaduto `unavailable`/`unavailable`), stato «entrato», pausa di 60 s avviata;
    - pausa: dopo un passeggero, richieste entro 59,999 s senza `refresh`; a 60 s una richiesta rifà il `refresh`; un rinnovo riuscito dopo la pausa la azzera;
    - apertura: token scaduto e rinnovo passeggero → uscito con l'errore, token conservati; token valido, rinnovo passeggero e profilo `not-guild-member` → token cancellati e messaggio; profilo `invalid-grant` → uscito con l'errore del rinnovo, un solo `refresh`.
  - Caso noto dal task 1 (revisione): se i 15 s scadono mentre si legge il corpo della risposta, `callSiteAuth` dà `unexpected` invece di `discord-unavailable`. Qui entrambi sono passeggeri, quindi per il pilota non cambia nulla; basta un test che lo confermi, o far restituire `discord-unavailable` a `callSiteAuth` quando il `signal` risulta interrotto.
  - Nota: finché non c'è il task 3, moduli e pagine ricevono ancora `null` da `getFreshSiteAccessToken` con il token scaduto e fanno uscire il pilota, come oggi. Non è un peggioramento.
  - Fuori dal task: moduli e pagine, README.
  - Verifica: test cambiati e nuovi prima rossi, poi verdi con `npx vitest run site/src/auth/`; `npm run check` verde; `npm run site:build` verde.
  - Dipende da: task 1.

- [x] **3 · Moduli e pagine non fanno uscire il pilota per un problema passeggero**
  - Obiettivo: criterio 13 della spec, README e chiusura.
  - File:
    - `site/src/components/DisconnectionTicketForm/DisconnectionTicketForm.tsx`, `site/src/components/ProtestForm/ProtestForm.tsx`: `getSiteAccessToken()`; `unavailable` → errore `problem` del modulo, senza `endExpiredSiteSession`; `signed-out` come oggi;
    - `site/src/components/ProtestVideoSection/ProtestVideoSection.tsx`: caricamento del video (`unavailable` del video) e link YouTube (`problem`); il riproduttore resta su `getFreshSiteAccessToken`;
    - `site/src/pages/DisconnectionTicketPage.tsx`, `site/src/pages/ProtestPage.tsx`: lettura dell'equipaggio, `unavailable` → problema del caricamento (`too-many-requests` / `unavailable`);
    - `site/src/pages/ProtestDetailPage.tsx`: `unavailable` → come gli altri errori passeggeri di oggi, senza uscire;
    - `README.md`, sezione del sito, punto «Troppe richieste»: durante il rinnovo automatico si resta entrati e basta riprovare l'azione dopo un minuto;
    - `docs/plans/backlog.md`: spuntare «Rinnovo non disponibile durante l'uso».
  - Test (nuovi, i componenti oggi non ne hanno; store simulato con `vi.mock('…/auth/siteAuthStore')`, come in `createSiteNotificationStore.test.ts`):
    - modulo del ticket: con `unavailable`/`unavailable` mostra «Invio non riuscito: riprova tra poco.», con `unavailable`/`too-many-requests` il testo delle troppe richieste; in entrambi `endExpiredSiteSession` non è chiamata e i campi restano compilati; con `signed-out` è chiamata come oggi;
    - modulo della protesta: gli stessi tre casi;
    - pagina Ticket: con `unavailable` mostra il problema del caricamento dell'equipaggio e non chiama `endExpiredSiteSession`;
    - sezione video: link YouTube con `unavailable` → errore del link, nessuna uscita.
    - pagina Protesta: con `unavailable` mostra «Impossibile leggere il tuo equipaggio: riprova tra poco.» e non chiama `endExpiredSiteSession` (è la prova manuale 4);
    - Nei test aspettare il testo che serve (`findByText`/`findByRole`), non solo il modulo.
  - Chiusura: spuntare in `docs/plans/setup-workflow.md`, Fase 9, la casella «Rinnovo dell'accesso al sito», nello stesso commit dell'implementazione.
  - Verifica: test nuovi prima rossi, poi verdi con `npx vitest run <file>`; `npm run check` verde; `npm run site:build` verde.
  - Dipende da: task 2.
