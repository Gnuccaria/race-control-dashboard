# Spec: l'equipaggio si riconosce solo dal ruolo collegato

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, ultima correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Quando un pilota apre un ticket di disconnessione o una protesta dal sito, il server ricava il suo equipaggio dai ruoli Discord. Oggi lo riconosce dal ruolo collegato nella scheda dell'equipaggio e, se l'equipaggio non ne ha uno, dal nome del ruolo («#16 …»). Decisione di Niko (opzione A): **il ruolo collegato nella scheda dell'equipaggio diventa l'unico modo di riconoscere l'equipaggio**. Il riconoscimento dal nome del ruolo si toglie, e con lui la lettura dei nomi dei ruoli con il bot. L'Organizzazione vede nell'app quali equipaggi non hanno ancora il ruolo collegato, così li può sistemare prima della pubblicazione.

## Fuori ambito
- Come si collega il ruolo (campo «Ruolo Discord» nella scheda dell'equipaggio, ID o menzione `<@&…>`): resta com'è.
- Il vincolo «un ruolo, un equipaggio»: c'è già (indice unico `crews_discord_role_id` della migrazione 0023, 409 `duplicate-crew-role`, testo `serverErrors['duplicate-role']` nell'app). Questa spec lo conferma con i test esistenti, non lo riscrive.
- Il bot per i messaggi nei canali degli equipaggi (risultati dei ticket, menzione del ruolo): resta. `DISCORD_BOT_TOKEN` resta configurato.
- I ruoli dell'app (Organizzazione, Direzione Gara, Commissari Sportivi) e l'accesso al sito: invariati.
- Ticket e proteste già salvati: tengono l'equipaggio e il ruolo con cui sono stati inviati.
- Schema del database: nessun cambio.
- Rendere obbligatorio il ruolo nella scheda dell'equipaggio: no, resta facoltativo (un equipaggio senza ruolo semplicemente non può scrivere dal sito).

## User story
- Come pilota sul sito voglio che, se il mio ruolo non è collegato a nessun equipaggio, il sito mi dica chiaramente di contattare l'Organizzazione, per sapere cosa fare.
- Come Organizzazione voglio vedere a colpo d'occhio quali equipaggi non hanno il ruolo Discord collegato, per collegarli prima che servano.
- Come Organizzazione, Direzione Gara e Commissari Sportivi voglio che ticket e proteste arrivino attribuiti all'equipaggio giusto, deciso solo da come l'Organizzazione ha configurato le schede.

## Criteri di accettazione

### Server: riconoscimento dell'equipaggio
1. Dato un pilota con, tra i suoi ruoli, esattamente un ruolo collegato a un equipaggio che partecipa ad almeno un campionato, quando apre il modulo dei ticket (`GET /public/disconnection-tickets/crew`), invia un ticket, apre il modulo delle proteste (`GET /public/protests/form`) o invia una protesta, allora il server usa quell'equipaggio, come oggi (il nome del ruolo non conta).
2. Dato un pilota senza nessun ruolo collegato a un equipaggio, anche se ha un ruolo il cui nome inizia con «#N» e l'equipaggio n. N esiste senza ruolo collegato, quando fa una delle richieste del criterio 1, allora il server risponde **422 `no-crew-role`** e non salva nulla.
3. Dato un pilota con i ruoli di **due o più equipaggi** collegati, allora il server risponde **422 `multiple-crew-roles`** e non salva nulla, come oggi: non sceglie un equipaggio a caso né il primo per numero.
4. Dato un pilota il cui unico ruolo collegato appartiene a un equipaggio senza campionati, allora il server risponde **422 `crew-not-found`** (non `no-crew-role`: il ruolo è collegato, manca il campionato). Un equipaggio senza campionati non entra nel conteggio del criterio 3: oggi `findTicketCrewsByRoleIds` lo scarta prima, e si mantiene così.
5. Il riconoscimento non chiama più Discord per leggere i nomi dei ruoli: funziona anche senza `DISCORD_BOT_TOKEN` e con il bot fuori dal server. Il server non risponde più `bot-unavailable` da queste rotte.
6. L'equipaggio mandato dal sito nel corpo (es. `crewId`) continua a non contare, come oggi.

### Server: un ruolo, un equipaggio (già in vigore, da confermare)
7. Dato un ruolo già collegato a un equipaggio, quando si crea o si modifica un altro equipaggio con lo stesso ruolo (anche scritto come menzione), allora il server risponde **409 `duplicate-crew-role`** e non salva. È già coperto da `server/test/crewsApi.test.ts` («salva il ruolo Discord dell'equipaggio…»): il test resta com'è; se non copre la menzione sul secondo equipaggio, si aggiunge quel caso.
8. Nell'app, il 409 mostra il testo esistente `serverErrors['duplicate-role']` («Questo ruolo Discord è già collegato a un altro equipaggio.»): nessun testo nuovo.

### Sito: cosa vede il pilota
9. Con `no-crew-role` il sito (modulo dei ticket, modulo delle proteste, invio di entrambi) mostra un messaggio che dice che il suo ruolo Discord non è collegato a nessun equipaggio e di contattare l'Organizzazione. Si riusa la chiave esistente `no-crew-role` in `site.tickets.crewProblems`, `site.tickets.errors` e `site.protests.errors`, cambiandone il testo (oggi cita l'esempio «#16 Vez Team Lime» e la direzione gara, che non valgono più). Testi proposti, un'unica costante per lingua usata nelle tre voci:
   - it: «Il tuo ruolo Discord non è collegato a nessun equipaggio: contatta l'Organizzazione per farlo collegare.»
   - en: «Your Discord role is not linked to any crew: contact the league organisers to have it linked.»
   - fr: «Votre rôle Discord n’est lié à aucun équipage : contactez l’organisation pour le faire lier.»
   - de: «Deine Discord-Rolle ist mit keinem Team verknüpft: Wende dich an die Organisation, damit sie verknüpft wird.»
10. Con `multiple-crew-roles` il testo dice di contattare l'Organizzazione (non più la direzione gara), che toglie il collegamento in più o il ruolo in più. Testi proposti (costante per lingua, nelle stesse tre voci):
   - it: «Hai i ruoli Discord di più equipaggi: contatta l'Organizzazione perché te ne resti uno solo.»
   - en: «You have the Discord roles of more than one crew: contact the league organisers so that you keep only one.»
   - fr: «Vous avez les rôles Discord de plusieurs équipages : contactez l’organisation pour n’en garder qu’un.»
   - de: «Du hast die Discord-Rollen mehrerer Teams: Wende dich an die Organisation, damit dir nur eine bleibt.»
11. Con `crew-not-found` il testo dice di contattare l'Organizzazione (non più la direzione gara). Testi proposti:
   - it: «Il tuo equipaggio non partecipa a nessun campionato: contatta l'Organizzazione.»
   - en: «Your crew is not in any championship: contact the league organisers.»
   - fr: «Votre équipage ne participe à aucun championnat : contactez l’organisation.»
   - de: «Dein Team nimmt an keiner Meisterschaft teil: Wende dich an die Organisation.»
12. `bot-unavailable` sparisce dai problemi dell'equipaggio: dal tipo `TicketCrewProblem`, da `CREW_PROBLEMS` di `site/src/api/disconnectionTickets.ts` e `site/src/api/protests.ts`, dai testi del sito nelle 4 lingue e da `ApiErrorCode`, se nessun'altra rotta lo usa. Un 503 dalle rotte dell'equipaggio ricade nel problema generico `unavailable`, come ogni altro 503.

### App: equipaggi senza ruolo collegato
13. In **Gestisci equipaggio**, un equipaggio che partecipa ad almeno un campionato e non ha il ruolo collegato ha l'avviso dei dati mancanti (icona accanto al nome, come per auto e colore) con «Ruolo Discord» tra i dati mancanti. Un equipaggio senza campionati non ha questo avviso (non può scrivere dal sito).
14. Nella barra dei filtri c'è un filtro **«Ruolo Discord»** con le opzioni «Tutti» e «Da collegare» (equipaggi in campionato senza ruolo collegato), che si somma agli altri filtri e si azzera con loro.
15. L'aiuto del campo «Ruolo Discord» (`crews.discordRoleHint`, nella creazione e nel dettaglio dell'equipaggio) perde l'ultima frase, che oggi descrive il riconoscimento dal nome del ruolo, e dice invece: «Senza ruolo collegato i piloti di questo equipaggio non possono mandare ticket né proteste dal sito.» Il resto dell'aiuto (dove copiare l'ID del ruolo) resta.
16. I nuovi testi dell'app sono nelle 4 lingue in `src/i18n/messages/` (francese con spazio fine insecabile prima di `? ! : ;`). Testi proposti:
   - nome del dato mancante e del filtro: la chiave esistente `crews.discordRole` («Ruolo Discord» e traduzioni), non un testo nuovo;
   - opzione del filtro: it «Da collegare», en «Not linked», fr «À lier», de «Nicht verknüpft»; «Tutti»: riusare il testo esistente degli altri filtri se adatto;
   - nuova ultima frase dell'aiuto del campo: it come al criterio 15; en «Without a linked role, this crew's drivers cannot send tickets or protests from the site.»; fr «Sans rôle lié, les pilotes de cet équipage ne peuvent pas envoyer de tickets ni de réclamations depuis le site.»; de «Ohne verknüpfte Rolle können die Fahrer dieses Teams keine Tickets oder Proteste über die Website senden.»
17. L'app non chiama il server in più: `discordRoleId` arriva già con l'elenco degli equipaggi (`SavedCrew`).

### Documenti
18. `CLAUDE.md`, sezione Convenzioni: la regola diventa «L'equipaggio di chi scrive dal sito si riconosce solo dal ruolo Discord collegato nella scheda dell'equipaggio; senza ruolo collegato non può mandare ticket né proteste.» Stessa frase in `docs/architettura.md` (riga «Equipaggio di chi scrive dal sito») e nella voce 26 di `docs/plans/conoscenze-approvate.md`.
19. `README.md`:
   - Gestione equipaggi, «Ruolo Discord»: il ruolo è l'unico modo in cui il sito riconosce l'equipaggio; senza ruolo collegato i piloti non possono mandare ticket né proteste; un ruolo può essere collegato a un solo equipaggio; un pilota con i ruoli di due equipaggi viene fermato finché non gliene resta uno. Togliere la frase sul nome «#16 Vez Team Lime».
   - Gestisci equipaggio: l'avviso e il filtro dei ruoli da collegare.
   - Sito, «Accesso con Discord»: l'equipaggio si riconosce dal ruolo Discord collegato dall'Organizzazione; senza, il sito dice di contattarla.
20. I commenti del codice che descrivono il riconoscimento dal nome (`ticketCrewFromRoles.ts`, `ticketRepository.ts`, `shared/disconnectionTicketRules.ts` su `DisconnectionTicketReport`) si aggiornano.

## Casi limite ed errori
- Pilota senza ruoli (solo `@everyone`): `no-crew-role`.
- Ruolo collegato a un equipaggio poi eliminato: il collegamento sparisce con l'equipaggio; il pilota riceve `no-crew-role`.
- Ruolo eliminato su Discord ma ancora collegato nella scheda: nessun pilota lo ha, quindi nessuno viene riconosciuto per quell'equipaggio; nell'app l'equipaggio non risulta «da collegare» (ha un ID). Si annota nel README: se si ricrea il ruolo su Discord, va ricollegato.
- Un pilota con un ruolo collegato a un equipaggio in campionato e un altro collegato a un equipaggio senza campionati: si riconosce il primo (criterio 4), come oggi.
- Due equipaggi con lo stesso ruolo: impossibile (criterio 7, indice unico nel database).
- Discord non raggiungibile per l'accesso: invariato (errori dell'accesso al sito, già gestiti).
- Permessi insufficienti: collegare il ruolo richiede gli stessi ruoli di oggi per modificare un equipaggio.
- Un equipaggio in campionato senza ruolo dopo la pubblicazione: i suoi piloti ricevono `no-crew-role` finché l'Organizzazione non lo collega; nessuna perdita di dati.

## Ordine di pubblicazione
Il server che toglie il riconoscimento dal nome si pubblica **solo dopo** che tutti gli equipaggi online in campionato hanno il ruolo collegato. I passi:

1. **Elenco degli equipaggi da collegare** (Niko, dal suo PC, sola lettura sul database online):

   ```bash
   cd server && npx wrangler d1 execute race-control --remote --command "SELECT number, name FROM crews WHERE discord_role_id IS NULL AND EXISTS (SELECT 1 FROM crew_championships WHERE crew_id = crews.id) ORDER BY number"
   ```

   È solo un `SELECT`: non modifica nulla. In alternativa, quando l'app con il task 2 è installata, lo stesso elenco si vede in Gestisci equipaggio con il filtro «Ruolo Discord: Da collegare» (con l'app di oggi: aprire ogni equipaggio e guardare il campo «Ruolo Discord»).
2. **Collegare i ruoli** nell'app (`desktop:dev:online` o app installata), scheda di ogni equipaggio, campo «Ruolo Discord». Il server di oggi già riconosce prima il ruolo collegato, quindi collegarli non cambia nulla per i piloti che oggi funzionano.
3. **Ricontrollare** con lo stesso comando del passo 1: il risultato deve essere vuoto.
4. **Unire la PR del task 3** (togli il riconoscimento dal nome) solo dopo il passo 3, così un deploy da `main` fatto nel frattempo non lo pubblica in anticipo.
5. **Pubblicare il server** (`/rilascio` o `npm run deploy` in `server/`, su richiesta di Niko). Il sito è servito dallo stesso Worker e si aggiorna insieme.
6. **Prova** sul sito vero con un account di un equipaggio collegato (modulo dei ticket e delle proteste si aprono) e, se possibile, con un account senza ruolo collegato (messaggio del criterio 9).

L'app con l'indicazione (task 2) si può rilasciare prima, dopo o insieme: non dipende dal server.

## Test esistenti da cambiare o togliere
Autorizzati da Niko per questa decisione:
- `server/test/disconnectionTicketsApi.test.ts`
  - «riconosce i ruoli di equipaggio dal nome "#numero …"»: **si toglie** (con `crewNumberFromRoleName` e il suo import).
  - «il sito legge l'equipaggio dal ruolo Discord di chi è entrato, con i nomi dei ruoli letti dal bot»: **si cambia**: il ruolo di Vez Team Lime è collegato nella scheda; il controllo sulle chiamate al bot diventa «il bot non viene mai chiamato».
  - «con il ruolo collegato nella scheda dell'equipaggio non serve il nome del ruolo né il bot»: resta; si toglie solo il commento sull'«altro ruolo "#N"» se non è più significativo (il caso `site-two-crews` con un solo ruolo collegato resta).
  - «un equipaggio con un altro ruolo collegato non si riconosce più dal nome "#N"»: **si cambia**: atteso `no-crew-role` invece di `crew-not-found` (il pilota non ha nessun ruolo collegato).
  - «spiega perché non trova l'equipaggio»: **si cambia**: i ruoli di equipaggio dei casi sono collegati nelle schede (`site-two-crews` con due ruoli collegati → `multiple-crew-roles`, `site-no-championship` con il ruolo collegato all'equipaggio senza campionati → `crew-not-found`); i casi `bot-unavailable` e «senza token del bot» si **sostituiscono** con: bot non funzionante o token mancante → l'equipaggio collegato si riconosce lo stesso (200).
  - Il resto del file (invio, risultato, messaggi nel canale) usa `site-vez`: il `beforeEach` collega il ruolo di Vez Team Lime (e quello di Firestarter Project / Fuori campionato dove serve); `GUILD_ROLES`, `botCalls` e `clearGuildRoleNamesForTests` restano solo se servono ancora a verificare che il bot non sia chiamato.
- `server/test/protestsApi.test.ts`: oggi i piloti sono riconosciuti dal nome dei ruoli (`GUILD_ROLES` e la risposta finta di `/guilds/guild-1/roles`): il `beforeEach` collega i ruoli nelle schede, `GUILD_ROLES` e quella risposta si tolgono; le attese non cambiano.
- `src/features/crews/ManageCrews.test.tsx` (e altri test dell'app sull'elenco equipaggi): se un'attesa sull'avviso dei dati mancanti cambia perché un equipaggio di prova in campionato non ha il ruolo, si aggiorna il dato di prova (aggiungendo il ruolo) invece dell'attesa, e lo si elenca nella PR.
- `site/src/api/disconnectionTickets.test.ts` e `site/src/api/protests.test.ts`: la riga `['bot-unavailable', 'bot-unavailable']` **si toglie** (o diventa `bot-unavailable` → `unavailable`, se si tiene il caso del codice sconosciuto).
- Altri test che si rompono per la rimozione vanno segnalati a Niko prima di cambiarli.

## Vincoli tecnici
- Si toglie `crewNumberFromRoleName` da `shared/disconnectionTicketRules.ts`, `findTicketCrewByNumber` da `server/src/tickets/ticketRepository.ts` e `server/src/siteAuth/discordGuildRoles.ts` (se non ha altri usi: oggi l'unico è `ticketCrewFromRoles.ts`).
- `findTicketCrewFromRoles` non riceve più `discordFetch` né `env` se non servono; i chiamanti (`ticketHandlers.ts`, `protestHandlers.ts`) si adeguano.
- La logica dei filtri e dei dati mancanti dell'app sta in `src/features/crews/model/crewList.ts` (`findMissingCrewFields`, `filterCrews`), coperta da test puri.
- ★ Regole in `shared/`, ricontrollate dal server: il riconoscimento è solo nel server (dipende dal database); «equipaggio in campionato senza ruolo» è una regola di sola visualizzazione nell'app. Nessuna regola nuova da condividere.
- ★ Testi in 4 lingue (it, en, fr, de): sì (criteri 9-11, 16).
- ★ Schema del database: migrazione nuova? **no** (l'indice unico c'è già).
- ★ Endpoint nuovi: nessuno; cambiano solo le risposte d'errore di rotte esistenti (sparisce `bot-unavailable`). `/nuovo-endpoint` punto «errori in 4 lingue» da rispettare.
- ★ README da aggiornare: **sì** (criterio 19).

## Impatto sul codice esistente
- Server: `server/src/tickets/ticketCrewFromRoles.ts`, `server/src/tickets/ticketRepository.ts`, `server/src/tickets/ticketHandlers.ts`, `server/src/protests/protestHandlers.ts`, `server/src/siteAuth/discordGuildRoles.ts` (via), `server/src/http/jsonResponse.ts`.
- Comuni: `shared/disconnectionTicketRules.ts`.
- Sito: `site/src/api/disconnectionTickets.ts`, `site/src/api/protests.ts`.
- App: `src/features/crews/model/crewList.ts`, `src/features/crews/components/CrewTable/CrewTable.tsx`, `src/features/crews/components/CrewFilterBar/CrewFilterBar.tsx`, `src/features/crews/components/CrewFields/CrewFields.tsx`.
- Testi: `src/i18n/messages/{it,en,fr,de}.ts`.
- Documenti: `CLAUDE.md`, `README.md`, `docs/architettura.md`, `docs/plans/conoscenze-approvate.md`, `docs/plans/setup-workflow.md` (voce della Fase 9).

## Prova manuale (Niko)
- `npm run server:dev` + `npm run seed:local` + `npm run desktop:dev:local`: in Gestisci equipaggio gli equipaggi di prova in campionato senza ruolo hanno l'avviso «Ruolo Discord»; il filtro «Da collegare» li mostra; collegando un ruolo l'avviso sparisce; collegando lo stesso ruolo a un secondo equipaggio compare «Questo ruolo Discord è già collegato a un altro equipaggio.».
- `npm run site:dev:local` con l'account Discord di prova: con il ruolo collegato il modulo dei ticket e delle proteste si apre; togliendo il collegamento compare il messaggio del criterio 9; con due ruoli collegati quello del criterio 10. Ripetere almeno una volta in inglese.
- Dopo la pubblicazione: passi 1, 3 e 6 dell'ordine di pubblicazione.

## Scelte fatte senza domande (da confermare in revisione)
- Pilota con i ruoli di due equipaggi: resta il rifiuto (`multiple-crew-roles`), non si sceglie un equipaggio.
- Destinatario dei messaggi del sito: l'Organizzazione (anche per `multiple-crew-roles` e `crew-not-found`, che oggi dicono «direzione gara»), perché è lei che gestisce le schede degli equipaggi.
- Avviso nell'app solo per gli equipaggi in almeno un campionato.
- `bot-unavailable` si toglie dai problemi dell'equipaggio invece di restare come codice morto.

## Domande aperte
- Nessuna.
