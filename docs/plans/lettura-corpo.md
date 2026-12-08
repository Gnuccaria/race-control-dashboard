# Piano: lettura del corpo delle richieste entro il limite

Spec: `docs/specs/lettura-corpo.md`. Fase 9 di `docs/plans/setup-workflow.md`, sesta correzione.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «il server smette di leggere i corpi oltre il limite».

## Task

- [ ] **1 · `readJsonBody` in streaming con rifiuto 413 e testo nell'app e nel sito**
  - Obiettivo: criteri 1–11 della spec.
  - File:
    - `server/src/http/readJsonBody.ts`:
      - nuova classe `RequestBodyTooLargeError` (esportata);
      - se `Content-Length` è un intero ≥ 0 (solo cifre) e supera `maxBytes`: lancia l'errore senza toccare `request.body`;
      - se `request.body` è nullo: `undefined`;
      - altrimenti legge con `getReader()`, somma `chunk.byteLength`; appena la somma supera `maxBytes` chiama `reader.cancel()` e lancia l'errore; a fine stream decodifica con `TextDecoder` (non `fatal`, come `request.text()`) e fa `JSON.parse` dentro il `try` di oggi;
      - commento della funzione aggiornato (non più «undefined se più grande di maxBytes»);
    - `server/src/http/jsonResponse.ts`: `'request-too-large'` in `ApiErrorCode`;
    - `server/src/app.ts`, `respond`: nel `catch`, se l'errore è `RequestBodyTooLargeError` la risposta è `errorResponse(413, 'request-too-large')` e passa da `logErrorResponse`; ogni altro errore resta 500 `unexpected`;
    - `server/src/siteAuth/siteDiscordAuth.ts` (riga ~196), `server/src/tickets/ticketHandlers.ts` (~56), `server/src/protests/protestHandlers.ts` (~184, ~209): il `.catch(() => null)` non deve inghiottire `RequestBodyTooLargeError` (rilanciarlo; il resto come oggi). Verificare che `handle` di `createSiteAuthHandlers` lo rilanci già (rilancia tutto ciò che non è `SiteAuthError`);
    - `src/i18n/messages/{it,en,fr,de}.ts`: `'request-too-large'` in `serverErrors` con i testi della spec; in `site.tickets.errors` e `site.protests.errors` lo stesso testo, preso dalla voce di `serverErrors` (es. una costante per lingua), non riscritto;
    - `src/services/serverApi.ts`: `'request-too-large': 'request-too-large'` in `ERROR_KIND_BY_SERVER_CODE`;
    - `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`: `'request-too-large'` nei tipi dei problemi e `if (code === 'request-too-large')` accanto a `too-many-requests`, prima delle regole sugli stati;
    - `.claude/skills/nuovo-endpoint/SKILL.md`, punto 4: «oltre il limite il server risponde 413 `request-too-large` senza leggere il resto del corpo».
  - Test (prima rossi, poi verdi):
    - `server/test/readJsonBody.test.ts`, chiamando la funzione con `new Request(...)`:
      - corpo JSON entro il limite, con e senza `Content-Length` (stream con `duplex: 'half'`): valore letto;
      - corpo lungo esattamente `maxBytes`: accettato; un byte in più: rifiutato;
      - `Content-Length` oltre il limite: `RequestBodyTooLargeError` e nessun `pull` sullo stream (stream di prova che conta le letture; `request.bodyUsed` resta `false`);
      - stream senza `Content-Length` oltre il limite, in più pezzi: errore, `cancel` chiamato, pezzi dopo il superamento mai chiesti;
      - `Content-Length` falso (dichiarato piccolo, corpo grande): errore dal conteggio;
      - caratteri accentati: rifiutato quando i byte UTF-8 superano il limite anche con meno caratteri;
      - `Content-Length` non valido (`abc`, `-1`, `1.5`) con corpo piccolo: letto normalmente;
      - corpo vuoto, JSON non valido o troncato: `undefined` (come oggi).
    - Caso d'API (in `server/test/siteAuthApi.test.ts` o in un file accanto): `POST /public/discord/session` con corpo oltre 4 KB → 413 `{ error: { code: 'request-too-large' } }`, nessuna chiamata a Discord. Uno su una rotta con `.catch(() => null)` (es. esito di una protesta o disponibilità dei ticket, con il ruolo giusto) → 413, non 422.
    - App: `src/services/serverApi.test.ts`, risposta 413 `request-too-large` → `errorKind: 'request-too-large'` (non `unexpected`).
    - Sito: `site/src/api/disconnectionTickets.test.ts` e `site/src/api/protests.test.ts`, 413 `request-too-large` → `problem: 'request-too-large'`; un 413 senza codice resta `unavailable` come oggi.
    - Invarianza (criteri 8-9): un caso d'API con corpo entro il limite ma JSON non valido risponde con lo stesso stato e codice di oggi (es. `POST /crews` → 422 `invalid-crew`); il test esistente del video oltre il limite (413 `video-too-large`, `server/test/protestsApi.test.ts`) resta com'è; nessun test esistente modificato.
  - Fuori dal task: caricamento dei video, valori dei limiti, limiti dei campi nei moduli (compreso «Aggiorna vetture», vedi spec), errori dell'accesso al sito.
  - Chiusura: aggiungere e spuntare in `docs/plans/setup-workflow.md`, Fase 9, la voce «Lettura del corpo delle richieste entro il limite (advisory privato): spec `docs/specs/lettura-corpo.md`, piano `docs/plans/lettura-corpo.md`», nello stesso commit dell'implementazione.
  - Verifica: `cd server && npx vitest run test/readJsonBody.test.ts` prima rosso poi verde; tutti i test dell'API verdi senza modifiche ai test esistenti; `npm run check` verde; `npm run site:build` verde; prova manuale della spec in `server:dev`.
  - Dipende da: niente.
