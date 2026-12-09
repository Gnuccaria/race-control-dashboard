# Spec: l'equipaggio si riconosce solo dall'ID del ruolo collegato

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, ultima correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Quando un pilota apre un ticket di disconnessione o una protesta dal sito, il server ricava il suo equipaggio dai ruoli Discord. Oggi lo riconosce dall'ID del ruolo collegato nella scheda dell'equipaggio (`crews.discord_role_id`) e, se l'equipaggio non ne ha uno, dal nome del ruolo («#16 …»). Decisione di Niko: **l'equipaggio si riconosce solo dall'ID del ruolo Discord collegato nella scheda**, come già succede per i ruoli dell'app (Organizzazione, Direzione Gara, Commissari Sportivi, riconosciuti dall'ID). Il riconoscimento dal nome si toglie del tutto. L'Organizzazione vede nell'app quali equipaggi non hanno ancora il ruolo collegato, così li sistema prima della pubblicazione.

## Stato attuale (verificato sul codice di `main`)
- **Unicità dell'ID**: già garantita su tre livelli.
  - Database: la migrazione `server/migrations/0023_crew_discord_role.sql` ha creato l'indice unico `crews_discord_role_id ON crews (discord_role_id) WHERE discord_role_id IS NOT NULL`, oltre al `CHECK` sul formato (17–20 cifre). Con l'indice in vigore il database non può contenere due equipaggi con lo stesso ID: i dati attuali lo rispettano per forza, se la 0023 è applicata online (passo 1 dell'«Ordine di pubblicazione» lo verifica).
  - Server: `findCrewConflict` in `server/src/crews/crewRepository.ts` controlla l'ID prima di salvare e risponde 409 `duplicate-crew-role`; coperto da `server/test/crewsApi.test.ts` («salva il ruolo Discord dell'equipaggio (anche dalla menzione), uno per equipaggio»).
  - App: il 409 diventa `duplicate-role` (`src/services/serverApi.ts`) con il testo «Questo ruolo Discord è già collegato a un altro equipaggio.» (`serverErrors['duplicate-role']`, 4 lingue). L'app non conosce gli equipaggi degli altri al momento della scrittura: il controllo resta del server.
  - Quindi **nessuna migrazione nuova**: un secondo indice unico sulla stessa colonna sarebbe un doppione. Se Niko vuole comunque un vincolo senza `WHERE` o con un altro nome, va deciso (vedi «Scelte da confermare»).
- **Come si collega il ruolo nell'app**: **a mano**. Il campo «Ruolo Discord» (`src/features/crews/components/CrewFields/CrewFields.tsx`) è una casella di testo dove si incolla l'ID del ruolo o la menzione `<@&…>`; `normalizeDiscordRoleId` (`shared/crewRules.ts`) la riduce all'ID. Nessun elenco dei ruoli del server Discord: `server/src/siteAuth/discordGuildRoles.ts` (`fetchGuildRoleNames`, lettura dei ruoli con il bot) lo usa solo il server, e solo per il riconoscimento dal nome. La scelta da elenco è proposta come **task facoltativo** (criteri 21-27), da decidere da Niko.
- **Riconoscimento**: `findTicketCrewFromRoles` (`server/src/tickets/ticketCrewFromRoles.ts`) cerca prima gli equipaggi con l'ID collegato (`findTicketCrewsByRoleIds`), poi legge i nomi dei ruoli con il bot e usa `crewNumberFromRoleName` (`shared/disconnectionTicketRules.ts`) e `findTicketCrewByNumber` (`server/src/tickets/ticketRepository.ts`).

## Fuori ambito
- Il formato dell'ID e la normalizzazione della menzione: invariati.
- Il bot per i messaggi nei canali degli equipaggi (risultati dei ticket, menzione del ruolo): resta, con `DISCORD_BOT_TOKEN`.
- I ruoli dell'app e l'accesso al sito: invariati.
- Ticket e proteste già salvati: tengono equipaggio e ruolo con cui sono stati inviati.
- Rendere obbligatorio il ruolo nella scheda: no, resta facoltativo (un equipaggio senza ruolo non può scrivere dal sito).
- Le migrazioni esistenti: non si toccano. Il commento della 0023 («Senza ruolo collegato l'equipaggio si riconosce ancora dal nome del ruolo») resta come storia; vale la regola in `CLAUDE.md`.

## User story
- Come pilota sul sito voglio che, se nessun mio ruolo è collegato a un equipaggio, il sito mi dica chiaramente di contattare l'Organizzazione, per sapere cosa fare.
- Come Organizzazione voglio vedere a colpo d'occhio quali equipaggi non hanno il ruolo Discord collegato, per collegarli prima che servano.
- Come Organizzazione, Direzione Gara e Commissari Sportivi voglio che ticket e proteste arrivino attribuiti all'equipaggio giusto, deciso solo dall'ID collegato nelle schede.

## Criteri di accettazione

### Server: riconoscimento dell'equipaggio
1. Dato un pilota che ha, tra i suoi ruoli, esattamente un ID collegato a un equipaggio che partecipa ad almeno un campionato, quando apre il modulo dei ticket (`GET /public/disconnection-tickets/crew`), invia un ticket, apre il modulo delle proteste (`GET /public/protests/form`) o invia una protesta, allora il server usa quell'equipaggio, come oggi. Il nome del ruolo non conta.
2. Dato un pilota senza nessun ID collegato a un equipaggio, anche se ha un ruolo il cui nome inizia con «#N» e l'equipaggio n. N esiste senza ruolo collegato, quando fa una delle richieste del criterio 1, allora il server risponde **422 `no-crew-role`** e non salva nulla.
3. Dato un pilota con gli ID di **due o più equipaggi** in campionato, allora il server risponde **422 `multiple-crew-roles`** e non salva nulla, come oggi: non sceglie un equipaggio.
4. Dato un pilota il cui unico ID collegato appartiene a un equipaggio senza campionati, allora il server risponde **422 `crew-not-found`** (il ruolo è collegato, manca il campionato). Un equipaggio senza campionati non entra nel conteggio del criterio 3, come oggi.
5. Il riconoscimento non chiama più Discord per leggere i nomi dei ruoli: funziona anche senza `DISCORD_BOT_TOKEN` e con il bot fuori dal server. Le rotte del criterio 1 non rispondono più `bot-unavailable`.
6. L'equipaggio mandato dal sito nel corpo (es. `crewId`) continua a non contare.

### Unicità dell'ID (già in vigore, da confermare con i test)
7. Dato un ID già collegato a un equipaggio, quando si crea o si modifica un altro equipaggio con lo stesso ID (scritto come ID o come menzione), allora il server risponde **409 `duplicate-crew-role`** e non salva. Il test esistente lo copre per `PUT` con ID e per `POST`; si aggiunge il caso della menzione sul secondo equipaggio.
8. Dato un inserimento diretto nel database di un secondo equipaggio con lo stesso ID (test del repository su SQLite in memoria con tutte le migrazioni), allora il database lo rifiuta (indice `crews_discord_role_id`). Il test è nuovo e documenta che il vincolo sta nel database.
9. Nell'app, il 409 mostra il testo esistente `serverErrors['duplicate-role']`: nessun testo nuovo.

### Sito: cosa vede il pilota
10. Con `no-crew-role` il sito (modulo dei ticket, modulo delle proteste, invio di entrambi) dice che nessun suo ruolo Discord è collegato a un equipaggio e di contattare l'Organizzazione. Si riusa la chiave esistente `no-crew-role` in `site.tickets.crewProblems`, `site.tickets.errors` e `site.protests.errors`, cambiandone il testo: oggi cita l'esempio «#16 Vez Team Lime» e la direzione gara, che non valgono più. Un'unica costante per lingua, usata nelle tre voci:
    - it: «Nessun tuo ruolo Discord è collegato a un equipaggio: contatta l'Organizzazione per farlo collegare.»
    - en: «None of your Discord roles is linked to a crew: contact the league organisers to have it linked.»
    - fr: «Aucun de vos rôles Discord n’est lié à un équipage : contactez l’organisation pour le faire lier.»
    - de: «Keine deiner Discord-Rollen ist mit einem Team verknüpft: Wende dich an die Organisation, damit sie verknüpft wird.»
11. Con `multiple-crew-roles` il testo rimanda all'Organizzazione (non più alla direzione gara):
    - it: «Hai i ruoli Discord di più equipaggi: contatta l'Organizzazione perché te ne resti uno solo.»
    - en: «You have the Discord roles of more than one crew: contact the league organisers so that you keep only one.»
    - fr: «Vous avez les rôles Discord de plusieurs équipages : contactez l’organisation pour n’en garder qu’un.»
    - de: «Du hast die Discord-Rollen mehrerer Teams: Wende dich an die Organisation, damit dir nur eine bleibt.»
12. Con `crew-not-found` il testo rimanda all'Organizzazione:
    - it: «Il tuo equipaggio non partecipa a nessun campionato: contatta l'Organizzazione.»
    - en: «Your crew is not in any championship: contact the league organisers.»
    - fr: «Votre équipage ne participe à aucun championnat : contactez l’organisation.»
    - de: «Dein Team nimmt an keiner Meisterschaft teil: Wende dich an die Organisation.»
13. `bot-unavailable` sparisce dai problemi dell'equipaggio: dal tipo `TicketCrewProblem`, da `CREW_PROBLEMS` di `site/src/api/disconnectionTickets.ts` e `site/src/api/protests.ts`, dai testi del sito nelle 4 lingue e da `ApiErrorCode` se nessun'altra rotta lo usa (se si fa il task facoltativo, la rotta dei ruoli lo riusa: vedi criterio 24). Un 503 dalle rotte dell'equipaggio ricade nel problema generico `unavailable`.

### App: equipaggi senza ruolo collegato
14. In **Gestisci equipaggio**, un equipaggio che partecipa ad almeno un campionato e non ha il ruolo collegato ha l'avviso dei dati mancanti (icona accanto al nome, come per auto e colore) con «Ruolo Discord» tra i dati mancanti. Un equipaggio senza campionati non ha questo avviso.
15. Nella barra dei filtri c'è il filtro **«Ruolo Discord»** con «Tutti» e «Da collegare» (equipaggi in campionato senza ruolo), che si somma agli altri filtri e si azzera con loro.
16. L'aiuto del campo «Ruolo Discord» (`crews.discordRoleHint`, nella creazione e nel dettaglio) perde l'ultima frase, che oggi descrive il riconoscimento dal nome, e dice invece: «Senza ruolo collegato i piloti di questo equipaggio non possono mandare ticket né proteste dal sito.» Il resto (dove copiare l'ID) resta.
17. Testi nuovi dell'app nelle 4 lingue in `src/i18n/messages/` (francese con spazio fine insecabile prima di `? ! : ;`):
    - nome del dato mancante e del filtro: chiave esistente `crews.discordRole`;
    - opzione del filtro: it «Da collegare», en «Not linked», fr «À lier», de «Nicht verknüpft»; «Tutti»: il testo esistente degli altri filtri, se adatto;
    - nuova ultima frase dell'aiuto: it come al criterio 16; en «Without a linked role, this crew's drivers cannot send tickets or protests from the site.»; fr «Sans rôle lié, les pilotes de cet équipage ne peuvent pas envoyer de tickets ni de réclamations depuis le site.»; de «Ohne verknüpfte Rolle können die Fahrer dieses Teams keine Tickets oder Proteste über die Website senden.»
18. L'app non chiama il server in più: `discordRoleId` arriva già con l'elenco degli equipaggi (`SavedCrew`).

### Documenti
19. `CLAUDE.md`, Convenzioni: «L'equipaggio di chi scrive dal sito si riconosce solo dall'ID del ruolo Discord collegato nella scheda dell'equipaggio (unico per equipaggio); senza ruolo collegato non può mandare ticket né proteste.» Stessa frase in `docs/architettura.md` («Equipaggio di chi scrive dal sito») e nella voce 26 di `docs/plans/conoscenze-approvate.md`.
20. `README.md`:
    - Gestione equipaggi, «Ruolo Discord»: è l'unico modo in cui il sito riconosce l'equipaggio; senza ruolo i piloti non possono mandare ticket né proteste; un ruolo appartiene a un solo equipaggio; un pilota con i ruoli di due equipaggi viene fermato finché non gliene resta uno; se un ruolo viene ricreato su Discord ha un ID nuovo e va ricollegato. Togliere la frase sul nome «#16 Vez Team Lime».
    - Gestisci equipaggio: l'avviso e il filtro dei ruoli da collegare.
    - Sito, «Accesso con Discord»: l'equipaggio si riconosce dal ruolo collegato dall'Organizzazione; senza, il sito dice di contattarla.
    - Commenti del codice che descrivono il riconoscimento dal nome (`ticketCrewFromRoles.ts`, `ticketRepository.ts`, `DisconnectionTicketReport` in `shared/disconnectionTicketRules.ts`): aggiornati.

### Facoltativo (da decidere da Niko): scelta del ruolo da elenco
21. Nella scheda dell'equipaggio il campo «Ruolo Discord» offre un menu con i ruoli del server Discord della lega (nome e, in piccolo, l'ID), ordinati per nome; la casella per incollare ID o menzione resta come alternativa.
22. Il menu esclude `@everyone` e i ruoli gestiti dalle integrazioni (bot); segna come già usati i ruoli collegati a un altro equipaggio (scelta possibile ma con l'avviso; il server risponde comunque 409).
23. Nuova rotta del server, solo **Organizzazione** (come creare e modificare un equipaggio), es. `GET /crews/discord-roles` (nome definitivo nel task, sotto il prefisso `/crews*` già in `run_worker_first`): restituisce `{ roles: [{ id, name }] }` letti con `fetchGuildRoleNames` (cache di 5 minuti) esteso per scartare `managed`. Segue `/nuovo-endpoint` (catalogo delle rotte, test d'accesso).
24. Bot non configurato o non raggiungibile: 503 `bot-unavailable`; l'app mostra un testo in 4 lingue («Non riesco a leggere i ruoli del server Discord: incolla l'ID del ruolo a mano.») e la casella resta usabile.
25. Il riconoscimento dell'equipaggio (criteri 1-6) **non** usa questa rotta né i nomi: il nome serve solo a chi sceglie nell'app.
26. Se Niko sceglie questo task, `discordGuildRoles.ts` resta (il task 3 non lo elimina); altrimenti il task 3 lo elimina.
27. README: la scelta da elenco in Gestione equipaggi.

## Casi limite ed errori
- Pilota senza ruoli (solo `@everyone`): `no-crew-role`.
- Equipaggio eliminato: il collegamento sparisce con lui; i suoi piloti ricevono `no-crew-role`.
- Ruolo eliminato e ricreato su Discord: ID diverso, nessuno viene riconosciuto finché non si ricollega; nell'app l'equipaggio non risulta «da collegare» (ha un ID, solo vecchio). Si scrive nel README; con il task facoltativo l'app può segnalare un ID collegato che non esiste più tra i ruoli del server (solo se la rotta risponde).
- Pilota con un ID collegato a un equipaggio in campionato e un altro collegato a un equipaggio senza campionati: vale il primo (criterio 4).
- Due equipaggi con lo stesso ID: impossibile (criteri 7-8).
- Discord non raggiungibile durante l'accesso al sito: invariato.
- Permessi: collegare il ruolo richiede il ruolo Organizzazione, come oggi.
- Equipaggio in campionato senza ruolo dopo la pubblicazione: i suoi piloti ricevono `no-crew-role` finché non viene collegato; nessuna perdita di dati.

## Ordine di pubblicazione
Il server che toglie il riconoscimento dal nome si pubblica **solo dopo** che tutti gli equipaggi online in campionato hanno il ruolo collegato. Comandi di **sola lettura** sul database online, da lanciare Niko dal suo PC (cartella del progetto):

1. **Controllo del vincolo e dei dati**:

   ```bash
   cd server && npx wrangler d1 migrations list race-control --remote
   ```

   Nell'elenco delle migrazioni ancora da applicare non deve comparire la 0023 (se compare, la si applica prima con `npm run db:migrate:remote`, che non è di sola lettura).

   ```bash
   cd server && npx wrangler d1 execute race-control --remote --command "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'crews_discord_role_id'"
   ```

   Deve restituire una riga.

   ```bash
   cd server && npx wrangler d1 execute race-control --remote --command "SELECT discord_role_id, COUNT(*) AS crews FROM crews WHERE discord_role_id IS NOT NULL GROUP BY discord_role_id HAVING COUNT(*) > 1"
   ```

   Deve restituire nessuna riga (con l'indice in vigore è garantito; il controllo lo conferma).
2. **Equipaggi da collegare**:

   ```bash
   cd server && npx wrangler d1 execute race-control --remote --command "SELECT number, name FROM crews WHERE discord_role_id IS NULL AND EXISTS (SELECT 1 FROM crew_championships WHERE crew_id = crews.id) ORDER BY number"
   ```

   In alternativa, con l'app del task 1 installata: Gestisci equipaggio, filtro «Ruolo Discord: Da collegare».
3. **Collegare i ruoli** nell'app (app installata o `desktop:dev:online`), scheda di ogni equipaggio, campo «Ruolo Discord». Il server di oggi riconosce già prima l'ID collegato: collegarli non cambia nulla per i piloti che oggi funzionano.
4. **Ricontrollare** con il comando del passo 2: risultato vuoto.
5. **Unire la PR del task 3** solo dopo il passo 4, così un deploy da `main` fatto nel frattempo non la pubblica in anticipo.
6. **Pubblicare il server** (`/rilascio` o `npm run deploy` in `server/`, su richiesta di Niko). Il sito è servito dallo stesso Worker e si aggiorna insieme.
7. **Prova** sul sito vero con un account di un equipaggio collegato (moduli di ticket e proteste si aprono) e, se possibile, con uno senza ruolo collegato (messaggio del criterio 10).

L'app dei task 1 e 4 si può rilasciare prima, dopo o insieme: non dipende dal task 3. Il task 4, se scelto, richiede il deploy del server con la rotta nuova prima di usare il menu nell'app installata.

## Test esistenti da cambiare o togliere
Autorizzati da Niko per questa decisione:
- `server/test/disconnectionTicketsApi.test.ts`
  - «riconosce i ruoli di equipaggio dal nome "#numero …"»: **si toglie** (con l'import di `crewNumberFromRoleName`).
  - «il sito legge l'equipaggio dal ruolo Discord di chi è entrato, con i nomi dei ruoli letti dal bot»: **si cambia**: l'ID di Vez Team Lime è collegato nella scheda; il controllo sulle chiamate al bot diventa «il bot dei ruoli non viene mai chiamato».
  - «con il ruolo collegato nella scheda dell'equipaggio non serve il nome del ruolo né il bot»: resta; si aggiorna solo il commento sull'«altro ruolo "#N"».
  - «un equipaggio con un altro ruolo collegato non si riconosce più dal nome "#N"»: **si cambia**: atteso `no-crew-role` invece di `crew-not-found`.
  - «spiega perché non trova l'equipaggio»: **si cambia**: gli ID dei casi sono collegati nelle schede (`site-two-crews` con due ID collegati → `multiple-crew-roles`; `site-no-championship` con l'ID collegato all'equipaggio senza campionati → `crew-not-found`); i casi `bot-unavailable` e «senza token del bot» si **sostituiscono** con: bot non funzionante o token mancante → l'equipaggio collegato si riconosce lo stesso (200).
  - `beforeEach`: collega gli ID degli equipaggi di prova; `GUILD_ROLES`, `botCalls` e `clearGuildRoleNamesForTests` restano solo se servono a verificare che il bot dei ruoli non sia chiamato.
- `server/test/protestsApi.test.ts`: oggi i piloti sono riconosciuti dal nome (`GUILD_ROLES` e la risposta finta di `/guilds/guild-1/roles`): il `beforeEach` collega gli ID nelle schede, `GUILD_ROLES` e quella risposta si tolgono; le attese non cambiano.
- `site/src/api/disconnectionTickets.test.ts` e `site/src/api/protests.test.ts`: la riga `['bot-unavailable', 'bot-unavailable']` **si toglie**.
- `src/features/crews/ManageCrews.test.tsx` (e altri test dell'elenco equipaggi): se un'attesa sull'avviso dei dati mancanti cambia solo perché un equipaggio di prova in campionato non ha il ruolo, si aggiorna il dato di prova (aggiungendo il ruolo), non l'attesa, e lo si elenca nella PR.
- Qualsiasi altro test che si rompe: fermarsi e segnalarlo a Niko.

## Vincoli tecnici
- Si tolgono `crewNumberFromRoleName` (`shared/disconnectionTicketRules.ts`), `findTicketCrewByNumber` (`server/src/tickets/ticketRepository.ts`) e, se il task 4 non è scelto, `server/src/siteAuth/discordGuildRoles.ts`.
- `findTicketCrewFromRoles` non riceve più `discordFetch` né `env` se non servono; i chiamanti (`ticketHandlers.ts`, `protestHandlers.ts`) si adeguano.
- Filtri e dati mancanti dell'app in `src/features/crews/model/crewList.ts` (`findMissingCrewFields`, `filterCrews`), con test puri.
- ★ Regole in `shared/`, ricontrollate dal server: il riconoscimento è solo nel server (dipende dal database); l'unicità è nel database e nel server; «in campionato senza ruolo» è solo visualizzazione nell'app.
- ★ Testi in 4 lingue (it, en, fr, de): sì (criteri 10-12, 17, 24).
- ★ Schema del database: migrazione nuova? **no**: l'indice unico c'è già dalla 0023 (vedi «Stato attuale»).
- ★ Endpoint nuovi: nessuno nei task obbligatori (cambiano solo le risposte d'errore di rotte esistenti); uno nel task facoltativo, solo Organizzazione, sotto `/crews*` (criterio 23).
- ★ README da aggiornare: **sì** (criterio 20, e 27 se si fa il task 4).

## Impatto sul codice esistente
- Server: `server/src/tickets/ticketCrewFromRoles.ts`, `server/src/tickets/ticketRepository.ts`, `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`, `server/src/siteAuth/discordGuildRoles.ts`, `server/src/http/jsonResponse.ts`; task 4: `server/src/app.ts`, `server/src/crews/crewHandlers.ts`, `server/test/support/routeCatalog.ts`.
- Comuni: `shared/disconnectionTicketRules.ts`.
- Sito: `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`.
- App: `src/features/crews/model/crewList.ts`, `components/CrewTable/CrewTable.tsx`, `components/CrewFilterBar/CrewFilterBar.tsx`; task 4: `components/CrewFields/CrewFields.tsx`, servizi degli equipaggi.
- Testi: `src/i18n/messages/{it,en,fr,de}.ts`.
- Documenti: `CLAUDE.md`, `README.md`, `docs/architettura.md`, `docs/plans/conoscenze-approvate.md`, `docs/plans/setup-workflow.md` (voce della Fase 9).

## Prova manuale (Niko)
- `npm run server:dev` + `npm run seed:local` + `npm run desktop:dev:local`: in Gestisci equipaggio gli equipaggi in campionato senza ruolo hanno l'avviso «Ruolo Discord»; il filtro «Da collegare» li mostra; collegando un ruolo l'avviso sparisce; lo stesso ID su un secondo equipaggio dà «Questo ruolo Discord è già collegato a un altro equipaggio.».
- `npm run site:dev:local` con l'account Discord di prova: con l'ID collegato i moduli di ticket e proteste si aprono; togliendo il collegamento compare il messaggio del criterio 10 (anche se il ruolo si chiama «#N …»); con due ID collegati quello del criterio 11. Almeno una volta in inglese.
- Task 4, se scelto: il menu elenca i ruoli del server di prova; con il bot spento compare il testo del criterio 24 e la casella resta usabile.
- Dopo la pubblicazione: passi 1, 4 e 7 dell'ordine di pubblicazione.

## Scelte da confermare (fatte senza domande)
- **Nessuna migrazione nuova**: il vincolo unico c'è già dalla 0023; al suo posto il test del criterio 8 e i controlli in sola lettura del passo 1. Se vuoi comunque una migrazione, dimmi cosa deve aggiungere.
- Pilota con i ruoli di due equipaggi: resta il rifiuto (`multiple-crew-roles`).
- Messaggi del sito rivolti all'Organizzazione anche per `multiple-crew-roles` e `crew-not-found`.
- Avviso nell'app solo per gli equipaggi in almeno un campionato.
- `bot-unavailable` si toglie dai problemi dell'equipaggio.
- Task 4 (scelta da elenco): facoltativo, non parte senza il tuo sì.

## Domande aperte
- Task 4 sì o no.
