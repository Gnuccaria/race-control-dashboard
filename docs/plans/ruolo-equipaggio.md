# Piano: l'equipaggio si riconosce solo dall'ID del ruolo collegato

Spec: `docs/specs/ruolo-equipaggio.md`. Fase 9 di `docs/plans/setup-workflow.md`, ultima correzione di sicurezza.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «l'equipaggio si riconosce solo dall'ID del ruolo collegato».

I task 1 e 2 non cambiano il comportamento del server e si possono unire subito. Il task 3 toglie il riconoscimento dal nome: la sua PR si unisce **solo dopo** i passi 1-4 dell'«Ordine di pubblicazione» della spec. Il task 4 è facoltativo e parte solo con il sì di Niko.

Nessuna migrazione: il vincolo unico su `crews.discord_role_id` c'è già dalla 0023 (spec, «Stato attuale»).

## Task

- [ ] **1 · App: equipaggi con il ruolo da collegare**
  - Obiettivo: criteri 14-18 della spec.
  - File:
    - `src/features/crews/model/crewList.ts`:
      - `MissingCrewField` con `'discordRole'`; `findMissingCrewFields` lo aggiunge se l'equipaggio ha almeno un campionato e `discordRoleId` è nullo o vuoto;
      - `CrewFilters` con `discordRole: '' | typeof MISSING_VALUE_FILTER` (`''` = tutti), in `EMPTY_CREW_FILTERS`, `hasActiveFilters` e `filterCrews` (`missing` = in campionato e senza ruolo);
    - `src/features/crews/components/CrewTable/CrewTable.tsx`: `missingFieldNames` con `discordRole: crewTexts.discordRole`;
    - `src/features/crews/components/CrewFilterBar/CrewFilterBar.tsx`: `Select` «Ruolo Discord» con «Tutti» e «Da collegare»;
    - `src/i18n/messages/{it,en,fr,de}.ts`: etichetta e opzioni del filtro (riusando `crews.discordRole` e, se adatto, il «tutti» esistente), nuova ultima frase di `crews.discordRoleHint` (criteri 16-17);
    - `README.md`, Gestione equipaggi: avviso e filtro. La frase sul nome «#16 Vez Team Lime» resta fino al task 3.
  - Test (prima rossi, poi verdi):
    - test puri di `crewList` (file esistente o nuovo `crewList.test.ts`): in campionato senza ruolo → `'discordRole'` tra i mancanti; con ruolo → no; senza campionati e senza ruolo → no; filtro `missing` sui tre casi; `hasActiveFilters` con il solo filtro del ruolo; il filtro si somma alla ricerca;
    - `src/features/crews/ManageCrews.test.tsx`: scegliendo «Da collegare» restano solo gli equipaggi in campionato senza ruolo (aspettare l'opzione con `src/test/chooseLoadedOption.ts` se il menu si carica); l'icona dei dati mancanti cita «Ruolo Discord»;
    - test esistenti che cambiano solo per il dato di prova: si aggiorna il dato, non l'attesa, e si elenca nella PR.
  - Fuori dal task: server, sito, `CLAUDE.md`.
  - Verifica: `npx vitest run src/features/crews` prima rosso poi verde; `npm run check` verde; prova manuale della spec (parte app) in `desktop:dev:local`.
  - Dipende da: niente.

- [ ] **2 · Sito: messaggi che rimandano all'Organizzazione; unicità dell'ID documentata dai test**
  - Obiettivo: criteri 7-12 della spec (solo testi e test; `bot-unavailable` resta fino al task 3).
  - File:
    - `src/i18n/messages/{it,en,fr,de}.ts`: una costante per lingua per ciascuno dei tre testi (`no-crew-role`, `multiple-crew-roles`, `crew-not-found`), usata in `site.tickets.crewProblems`, `site.tickets.errors` e `site.protests.errors` al posto dei testi ripetuti di oggi; francese con ` ` prima dei due punti.
  - Test (prima rossi, poi verdi):
    - un test del sito che mostra il problema `no-crew-role` (pagina del ticket o delle proteste, con l'API finta) e controlla il testo nuovo in italiano;
    - `server/test/crewsApi.test.ts`: caso nuovo (aggiunto, il test esistente non si modifica) con la menzione `<@&…>` dello stesso ID sul secondo equipaggio → 409 `duplicate-crew-role` (criterio 7);
    - test nuovo del vincolo nel database (criterio 8), es. in `server/test/crewsApi.test.ts` o in un file accanto: due `INSERT` diretti in `crews` con lo stesso `discord_role_id` sul database in memoria con tutte le migrazioni → il secondo fallisce; due equipaggi con `discord_role_id` nullo → accettati;
    - se esiste un test che controlla le chiavi uguali nelle 4 lingue, resta verde senza modifiche.
  - Fuori dal task: logica del server e del sito, codici d'errore.
  - Verifica: i test nuovi del sito prima rossi poi verdi (quelli del vincolo sono verdi da subito: documentano lo stato attuale, scriverlo nella PR); `npm run check` verde; `npm run site:build` verde.
  - Dipende da: niente.

- [ ] **3 · Server: l'equipaggio si riconosce solo dall'ID del ruolo collegato**
  - **Prima di iniziare**: chiedere a Niko (1) l'esito dei passi 1-4 dell'«Ordine di pubblicazione» sul database online, (2) se ha deciso il task 4 (se sì, `discordGuildRoles.ts` non si elimina). Il branch si può preparare; se la conferma (1) manca, scriverlo in cima alla descrizione della PR: «da unire solo dopo che gli equipaggi online hanno tutti il ruolo collegato».
  - Obiettivo: criteri 1-6, 13, 19-20 della spec.
  - File:
    - `server/src/tickets/ticketCrewFromRoles.ts`: solo l'ID collegato; nessun ID collegato → `no-crew-role`; più equipaggi in campionato → `multiple-crew-roles`; ID collegato solo a equipaggi senza campionati → `crew-not-found` (oggi `findTicketCrewsByRoleIds` scarta quelle righe: va distinto «nessun ID collegato» da «collegato a un equipaggio senza campionati», es. restituendo anche le righe senza campionati); niente `discordFetch`/`env` se non servono più; commento aggiornato;
    - `server/src/tickets/ticketRepository.ts`: via `findTicketCrewByNumber`; `findTicketCrewsByRoleIds` adeguata;
    - `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`: chiamata adeguata; `crewProblemResponse` sempre 422;
    - `server/src/siteAuth/discordGuildRoles.ts`: eliminato se il task 4 non è scelto (verificare con `rg` che non abbia altri usi);
    - `shared/disconnectionTicketRules.ts`: via `crewNumberFromRoleName` e `'bot-unavailable'` da `TicketCrewProblem`; commento di `DisconnectionTicketReport`;
    - `server/src/http/jsonResponse.ts`: via `'bot-unavailable'` da `ApiErrorCode` se nessun'altra rotta lo usa;
    - `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`: via `'bot-unavailable'` da `CREW_PROBLEMS`;
    - `src/i18n/messages/{it,en,fr,de}.ts`: via le voci `bot-unavailable` del sito;
    - `CLAUDE.md`, `docs/architettura.md`, `docs/plans/conoscenze-approvate.md` (voce 26): la frase del criterio 19;
    - `README.md`: resto del criterio 20.
  - Test:
    - cambiare o togliere **solo** i test elencati nella spec («Test esistenti da cambiare o togliere»), come descritto lì: prima i test (rossi con il codice di oggi), poi il codice;
    - nuovi casi in `server/test/disconnectionTicketsApi.test.ts`: pilota con un ruolo chiamato «#16 …» non collegato e l'equipaggio 16 senza ruolo → 422 `no-crew-role` e nessun ticket salvato; bot non funzionante o senza `DISCORD_BOT_TOKEN` → l'equipaggio collegato si riconosce (200) e il bot dei ruoli non viene chiamato; due ID collegati → `multiple-crew-roles` anche nell'invio; ID collegato a un equipaggio senza campionati → `crew-not-found`;
    - in `server/test/protestsApi.test.ts`: ruolo «#N …» non collegato → `no-crew-role` sul modulo e sull'invio;
    - altri test esistenti che si rompono: fermarsi e segnalarlo a Niko.
  - Chiusura: aggiungere e spuntare in `docs/plans/setup-workflow.md`, Fase 9, la voce «L'equipaggio si riconosce solo dall'ID del ruolo collegato (advisory privato): spec `docs/specs/ruolo-equipaggio.md`, piano `docs/plans/ruolo-equipaggio.md`», nello stesso commit dell'implementazione.
  - Verifica: `cd server && npx vitest run test/disconnectionTicketsApi.test.ts test/protestsApi.test.ts test/crewsApi.test.ts` prima rosso poi verde; `rg -n "crewNumberFromRoleName|findTicketCrewByNumber"` senza risultati nel codice; `rg -n "bot-unavailable|fetchGuildRoleNames"` senza risultati nel codice (salvo il task 4 già fatto); `npm run check` verde; `npm run site:build` verde; prova manuale della spec (parte sito) in `server:dev` + `site:dev:local`.
  - Dipende da: task 2; conferma di Niko sul database online per l'unione della PR.

- [ ] **4 · (Facoltativo, solo con il sì di Niko) App: scelta del ruolo da un elenco**
  - Obiettivo: criteri 21-27 della spec.
  - File:
    - `server/src/siteAuth/discordGuildRoles.ts`: oltre ai nomi, una funzione che restituisce `{ id, name }[]` senza `@everyone` (ID uguale a quello del server) e senza ruoli `managed`, con la stessa cache; se il task 3 l'ha già eliminato, si ripristina da `git` (stesso codice) ed estende;
    - `server/src/crews/crewHandlers.ts` + `server/src/app.ts`: rotta `GET` solo Organizzazione (es. `/crews/discord-roles`; verificare che non si scontri con `/crews/:id`), 503 `bot-unavailable` se il bot non risponde; catalogo delle rotte nel commento di `app.ts`;
    - `server/test/support/routeCatalog.ts`: la rotta in `PROTECTED_ROUTES` con `organization`;
    - `src/services/serverApi.ts` (o servizi degli equipaggi): chiamata e `bot-unavailable` in `ERROR_KIND_BY_SERVER_CODE`;
    - `src/features/crews/components/CrewFields/CrewFields.tsx` (+ hook): menu dei ruoli accanto alla casella, ruoli già usati segnati; con errore, testo del criterio 24 e solo la casella;
    - `src/i18n/messages/{it,en,fr,de}.ts`: etichetta del menu, «già collegato a …», testo del criterio 24 in `serverErrors`;
    - `README.md`: criterio 27.
  - Test (prima rossi, poi verdi): API (elenco filtrato e ordinato; 403 per gli altri ruoli; 503 con bot spento o token mancante; cache: il bot è chiamato una volta); app (il menu compila l'ID; ruolo già usato segnato; con 503 la casella resta e compare il testo).
  - Segue `/nuovo-endpoint` punto per punto (il prefisso `/crews*` è già in `run_worker_first`).
  - Verifica: test nuovi prima rossi poi verdi; `npm run check` verde; prova manuale della spec (task 4).
  - Dipende da: task 1 (stessa scheda); indipendente dal task 3.

## Dopo il task 3 (Niko)
Passi 6 e 7 dell'«Ordine di pubblicazione» della spec: pubblicazione del server con `/rilascio` o `npm run deploy` (su richiesta esplicita) e prova sul sito vero. Le app dei task 1 e 4 si rilasciano quando si vuole.
