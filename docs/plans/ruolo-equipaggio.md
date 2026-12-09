# Piano: l'equipaggio si riconosce solo dal ruolo collegato

Spec: `docs/specs/ruolo-equipaggio.md`. Fase 9 di `docs/plans/setup-workflow.md`, ultima correzione di sicurezza.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «l'equipaggio si riconosce solo dal ruolo collegato».

I task 1 e 2 non cambiano il comportamento del server e si possono unire subito. Il task 3 toglie il riconoscimento dal nome: la sua PR si unisce **solo dopo** i passi 1-3 dell'«Ordine di pubblicazione» della spec (tutti gli equipaggi online in campionato hanno il ruolo collegato).

## Task

- [ ] **1 · App: equipaggi con il ruolo da collegare**
  - Obiettivo: criteri 13-17 della spec.
  - File:
    - `src/features/crews/model/crewList.ts`:
      - `MissingCrewField` con `'discordRole'`; `findMissingCrewFields` lo aggiunge se l'equipaggio ha almeno un campionato e `discordRoleId` è nullo (o vuoto);
      - `CrewFilters` con `discordRole: '' | typeof MISSING_VALUE_FILTER` (`''` = tutti), in `EMPTY_CREW_FILTERS`, `hasActiveFilters` e `filterCrews` (`missing` = in campionato e senza ruolo);
    - `src/features/crews/components/CrewTable/CrewTable.tsx`: `missingFieldNames` con `discordRole: crewTexts.discordRole`;
    - `src/features/crews/components/CrewFilterBar/CrewFilterBar.tsx`: `Select` «Ruolo Discord» con «Tutti» e «Da collegare»;
    - `src/i18n/messages/{it,en,fr,de}.ts`: etichetta e opzioni del filtro (riusando `crews.discordRole` e, se adatto, il testo «tutti» esistente), nuova ultima frase di `crews.discordRoleHint` (criterio 15, testi al criterio 16);
    - `README.md`, Gestione equipaggi: l'avviso e il filtro (parte del criterio 19 che riguarda l'app). La frase sul nome «#16 Vez Team Lime» resta fino al task 3.
  - Test (prima rossi, poi verdi):
    - test puri di `crewList` (file esistente accanto al modello, o nuovo `crewList.test.ts`): equipaggio in campionato senza ruolo → `'discordRole'` tra i mancanti; con ruolo → no; senza campionati e senza ruolo → no; filtro `missing` sui tre casi; `hasActiveFilters` con il solo filtro del ruolo; il filtro si somma alla ricerca;
    - `src/features/crews/ManageCrews.test.tsx`: scegliendo «Da collegare» la tabella mostra solo gli equipaggi in campionato senza ruolo (aspettare l'opzione con `src/test/chooseLoadedOption.ts` se il menu si carica); l'icona dei dati mancanti cita «Ruolo Discord».
    - Se un test esistente cambia solo perché un equipaggio di prova in campionato non ha il ruolo: aggiornare il dato di prova, non l'attesa, ed elencarlo nella PR (spec, «Test esistenti»).
  - Fuori dal task: server, sito, `CLAUDE.md`.
  - Verifica: `npx vitest run src/features/crews` prima rosso poi verde; `npm run check` verde; prova manuale della spec (parte app) in `desktop:dev:local`.
  - Dipende da: niente.

- [ ] **2 · Sito: messaggi che rimandano all'Organizzazione**
  - Obiettivo: criteri 9-11 della spec (solo testi; `bot-unavailable` resta fino al task 3).
  - File:
    - `src/i18n/messages/{it,en,fr,de}.ts`: una costante per lingua per ciascuno dei tre testi (`no-crew-role`, `multiple-crew-roles`, `crew-not-found`), usata in `site.tickets.crewProblems`, `site.tickets.errors` e `site.protests.errors` al posto dei tre testi ripetuti di oggi; francese con ` ` prima dei due punti, come le voci vicine.
  - Test (prima rossi, poi verdi):
    - un test del sito che mostra il problema `no-crew-role` (pagina del ticket o delle proteste, con l'API finta) e controlla il testo nuovo in italiano;
    - se esiste un test che controlla le chiavi uguali nelle 4 lingue, deve restare verde senza modifiche.
  - Fuori dal task: logica del server e del sito, codici d'errore.
  - Verifica: il test nuovo prima rosso poi verde; `npm run check` verde; `npm run site:build` verde.
  - Dipende da: niente.

- [ ] **3 · Server: l'equipaggio si riconosce solo dal ruolo collegato**
  - **Prima di iniziare**: chiedere a Niko se il comando del passo 1 dell'«Ordine di pubblicazione» (spec) dà un risultato vuoto sul database online. Si può preparare il branch, ma la PR si apre dicendo nella descrizione che va unita solo dopo quella conferma; se Niko non l'ha ancora data, scriverlo in cima alla descrizione.
  - Obiettivo: criteri 1-7, 12, 18-20 della spec.
  - File:
    - `server/src/tickets/ticketCrewFromRoles.ts`: solo `findTicketCrewsByRoleIds`; nessun ruolo collegato → `no-crew-role`, più di uno → `multiple-crew-roles`, ruolo collegato solo a equipaggi senza campionati → `crew-not-found` (oggi `findTicketCrewsByRoleIds` li scarta: serve distinguere «nessun ruolo collegato» da «collegato a un equipaggio senza campionati», es. con una seconda query o restituendo anche le righe senza campionati); niente `discordFetch`/`env` se non servono più; commento aggiornato;
    - `server/src/tickets/ticketRepository.ts`: via `findTicketCrewByNumber`;
    - `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`: chiamata adeguata; `crewProblemResponse` senza il caso `bot-unavailable` (sempre 422);
    - `server/src/siteAuth/discordGuildRoles.ts`: eliminato (verificare con `rg` che non abbia altri usi);
    - `shared/disconnectionTicketRules.ts`: via `crewNumberFromRoleName` e `'bot-unavailable'` da `TicketCrewProblem`; commento di `DisconnectionTicketReport` («dal ruolo Discord collegato all'equipaggio»);
    - `server/src/http/jsonResponse.ts`: via `'bot-unavailable'` da `ApiErrorCode` se nessun'altra rotta lo usa (`rg`);
    - `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`: via `'bot-unavailable'` da `CREW_PROBLEMS`;
    - `src/i18n/messages/{it,en,fr,de}.ts`: via le voci `bot-unavailable` del sito;
    - `CLAUDE.md`, `docs/architettura.md`, `docs/plans/conoscenze-approvate.md` (voce 26): la frase del criterio 18;
    - `README.md`: resto del criterio 19 (Ruolo Discord in Gestione equipaggi senza la frase sul nome «#16 …»; un ruolo un equipaggio; pilota con due ruoli; ruolo ricreato su Discord da ricollegare; Accesso con Discord del sito).
  - Test:
    - cambiare o togliere **solo** i test elencati nella spec («Test esistenti da cambiare o togliere»), come descritto lì: prima i test cambiati (rossi con il codice di oggi), poi il codice;
    - nuovi casi in `server/test/disconnectionTicketsApi.test.ts`: pilota con un ruolo «#16 …» e l'equipaggio 16 senza ruolo collegato → 422 `no-crew-role` e nessun ticket salvato; con il bot non funzionante o senza `DISCORD_BOT_TOKEN` l'equipaggio collegato si riconosce (200) e il bot dei ruoli non viene chiamato; due ruoli collegati → `multiple-crew-roles` anche nell'invio (nessun ticket);
    - in `server/test/protestsApi.test.ts`: pilota con un ruolo «#N …» non collegato → `no-crew-role` sul modulo e sull'invio;
    - `server/test/crewsApi.test.ts`: se manca, il caso del criterio 7 con la menzione `<@&…>` sul secondo equipaggio → 409 `duplicate-crew-role` (aggiunta, il test esistente non si modifica);
    - qualsiasi altro test esistente che si rompe: fermarsi e segnalarlo a Niko.
  - Chiusura: aggiungere e spuntare in `docs/plans/setup-workflow.md`, Fase 9, la voce «L'equipaggio si riconosce solo dal ruolo collegato (advisory privato): spec `docs/specs/ruolo-equipaggio.md`, piano `docs/plans/ruolo-equipaggio.md`», nello stesso commit dell'implementazione.
  - Verifica: `cd server && npx vitest run test/disconnectionTicketsApi.test.ts test/protestsApi.test.ts test/crewsApi.test.ts` prima rosso poi verde; `rg -n "crewNumberFromRoleName|fetchGuildRoleNames|bot-unavailable"` senza risultati nel codice (solo nei documenti storici); `npm run check` verde; `npm run site:build` verde; prova manuale della spec (parte sito) in `server:dev` + `site:dev:local`.
  - Dipende da: task 2 (i testi del sito); conferma di Niko sul database online per l'unione della PR.

## Dopo il task 3 (Niko)
Passi 5 e 6 dell'«Ordine di pubblicazione» della spec: pubblicazione del server con `/rilascio` o `npm run deploy` (su richiesta esplicita) e prova sul sito vero. L'app del task 1 si rilascia quando si vuole.
