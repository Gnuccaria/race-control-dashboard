# Spec: rinnovo dell'accesso al sito

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, quinta correzione di sicurezza. Unisce due voci:
- un advisory privato sul rinnovo dell'accesso al sito. Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory;
- la voce del backlog «Rinnovo non disponibile durante l'uso» (sezione Test, accesso al sito), cioè il criterio 9 di `docs/specs/protezione-sovraccarico.md` rimandato nel task 2 di quel piano.

## Obiettivo
Il sito rinnova da solo l'accesso con Discord quando il token sta per scadere (`site/src/auth/siteAuthStore.ts`). Oggi più richieste, nella stessa scheda o in schede diverse, possono avviare ognuna il proprio rinnovo con lo stesso token di rinnovo; e se il rinnovo non riesce per un problema passeggero (Discord o server non disponibili, troppe richieste) il pilota risulta uscito, anche se i token restano salvati.

Dopo questo lavoro c'è **un solo rinnovo alla volta** in tutto il browser, e un problema passeggero **non fa uscire** il pilota: resta entrato e il rinnovo si riprova alla richiesta successiva.

## Fuori ambito
- Server, endpoint `/public/discord/*` e loro limiti di frequenza: non cambiano.
- Accesso dell'app desktop (`src/features/auth/`).
- Inizio dell'accesso (`signInWithDiscord`), ritorno da Discord (`completeSignIn`), uscita (`signOutOfSite`).
- Gli altri comportamenti «SOSPETTO» del backlog: archiviazione del browser non disponibile, `invalid-request` del profilo riprovato tre volte, token illeggibili lasciati in `localStorage`.
- La voce del backlog «Errori passeggeri mostrati come "non trovato" o "accedi"»: le pagine di dettaglio di protesta e ticket e il riproduttore del video continuano a mostrare «non trovato» / «non disponibile» per un problema passeggero, come oggi per gli altri errori. Qui si garantisce solo che non facciano più uscire il pilota.
- Allineare lo stato tra schede (es. uscita in una scheda che si riflette subito nelle altre con l'evento `storage`): ogni scheda continua a leggere i token salvati quando le servono.
- Nuovi tentativi a tempo: nessun timer riprova il rinnovo da solo.

## User story
Come pilota sul sito voglio restare entrato anche con più schede aperte e quando Discord o il server rispondono male per un momento, per mandare ticket e proteste senza dover rifare l'accesso.

## Criteri di accettazione

### Un solo rinnovo alla volta
1. Dato un token in scadenza (meno di 5 minuti per le richieste, meno di un giorno all'apertura), quando nella stessa scheda partono più richieste che chiedono il token, allora parte **una sola** richiesta di rinnovo (`POST /public/discord/refresh`); le altre attendono la stessa promessa e ricevono lo stesso esito (es. tutte il nuovo token di accesso).
2. Il rinnovo all'apertura (`restoreSiteSession`) e quello prima delle richieste usano lo stesso percorso: anche un'apertura e una richiesta contemporanee fanno un solo rinnovo.
3. Tra schede diverse il rinnovo si fa dentro un blocco del browser (Web Locks API, `navigator.locks.request`) con un nome fisso (es. `race-control-site-discord-refresh`). Dentro il blocco si **rileggono i token salvati**:
   - se il token di rinnovo salvato è diverso da quello da cui si era partiti, un'altra scheda ha già rinnovato: si usano i token salvati, **senza** nuova richiesta;
   - se i token salvati non ci sono più (uscita da un'altra scheda), il pilota risulta uscito, senza richiesta e senza messaggio;
   - altrimenti si chiama il server e si salvano i nuovi token prima di lasciare il blocco.
4. Se il browser non ha Web Locks (`navigator.locks` assente) o la richiesta del blocco dà errore, il rinnovo si fa senza blocco tra schede, con la sola promessa condivisa nella scheda (criterio 1). Nessun errore visibile.
5. Finito il rinnovo (riuscito o no) la promessa si libera: una richiesta successiva che trova ancora il token in scadenza ne avvia uno nuovo.
6. Il test oggi segnato «SOSPETTO» in `site/src/auth/siteAuthStore.test.ts` («due richieste insieme con il token in scadenza: due rinnovi con lo stesso token di rinnovo») cambia per decisione di Niko: descrive un solo rinnovo. Con il codice di oggi deve fallire, con la correzione passare.

### Rinnovo non riuscito per un problema passeggero
7. Esiti del rinnovo:
   - **riuscito**: si salvano i nuovi token e il profilo, come oggi;
   - **rifiutato** (`invalid-grant`, `invalid-request`): token cancellati, uscito senza messaggio, come oggi;
   - **non più nel server Discord** (`not-guild-member`): token cancellati, uscito con il messaggio, come oggi;
   - **passeggero** (ogni altro codice: `discord-unavailable`, `too-many-requests`, `server-outdated`, `unexpected`): i token restano e **lo stato resta «entrato»**.
8. Nuova funzione dello store per chi deve fare una richiesta (es. `getSiteAccessToken()`), con esito:
   - `{ status: 'ready', accessToken }`;
   - `{ status: 'signed-out' }`: non si è entrati, mancano i token o il rinnovo è stato rifiutato;
   - `{ status: 'unavailable', problem: 'too-many-requests' | 'unavailable' }`: rinnovo passeggero non riuscito e token di accesso già scaduto. `problem` è `too-many-requests` solo con quel codice, `unavailable` per gli altri passeggeri: sono i nomi che moduli e pagine usano già, con i loro testi.
9. Rinnovo passeggero non riuscito durante l'uso:
   - se il token di accesso salvato **non è ancora scaduto** (`expiresAt > adesso`), l'esito è `ready` con quel token: la richiesta parte e riesce;
   - se è già scaduto, l'esito è `unavailable`;
   - in entrambi i casi lo stato resta «entrato» e i token non cambiano.
10. Quando si riprova: alla prossima richiesta che chiede il token, senza timer. Dopo un rinnovo passeggero non riuscito, però, per **60 secondi** quella scheda non ne avvia un altro (il limite di frequenza dura un minuto e le notifiche chiedono il token ogni 10 secondi): nel frattempo l'esito segue il criterio 9 senza chiamare il server. Passati i 60 secondi, la richiesta successiva riprova il rinnovo.
11. `getFreshSiteAccessToken()` resta, con la firma di oggi (`string | null`): restituisce il token se l'esito è `ready`, altrimenti `null`, e non cambia mai lo stato da sola. La usano solo i punti dove `null` non fa uscire (notifiche, riproduttore del video, dettaglio del ticket).
12. Moduli e pagine che oggi, con `null`, chiamano `endExpiredSiteSession()` passano alla nuova funzione e con `unavailable` **non** fanno uscire il pilota:
    - invio del ticket (`DisconnectionTicketForm`) e della protesta (`ProtestForm`), aggiunta del link YouTube (`ProtestVideoSection`): mostrano l'errore `too-many-requests` o `unavailable` del modulo, i dati scritti restano;
    - caricamento del video dalla pagina della protesta (`ProtestVideoSection`): problema `unavailable` del video;
    - lettura dell'equipaggio nelle pagine Ticket e Protesta (`DisconnectionTicketPage`, `ProtestPage`): problema `too-many-requests` o `unavailable` del caricamento, con i testi che esistono già;
    - dettaglio della protesta (`ProtestDetailPage`): si comporta come per gli altri errori passeggeri di oggi (vedi Fuori ambito), senza uscire.
    Con `signed-out` tutti continuano a chiamare `endExpiredSiteSession()` come oggi.
13. Il test oggi segnato «SOSPETTO» in `site/src/auth/siteAuthStore.test.ts` («rinnovo non disponibile: null e uscito con l'errore, ma i token restano») cambia per decisione di Niko: con il token di accesso non ancora scaduto descrive l'esito `ready` con il vecchio token e lo stato «entrato». Si aggiunge il caso con il token già scaduto (`unavailable`, stato «entrato»). Con il codice di oggi devono fallire, con la correzione passare.
14. Il test «rinnovo prima di una richiesta con too-many-requests» di `site/src/auth/siteAuthTooManyRequests.test.ts` descrive lo stesso comportamento rimandato (criterio 9 di `protezione-sovraccarico`): cambia allo stesso modo, nell'ambito dell'autorizzazione di Niko.

### Rinnovo all'apertura del sito
15. All'apertura, con token a meno di un giorno dalla scadenza e rinnovo passeggero non riuscito:
    - se il token di accesso non è ancora scaduto, si rilegge il profilo (con i tentativi di oggi, `fetchProfileWithRetry`) e, se arriva, il pilota **entra**; il rinnovo si riprova alla prima richiesta, con la pausa del criterio 10;
    - se il profilo dà `not-guild-member`, token cancellati e messaggio, come oggi;
    - se il profilo dà `invalid-grant` o un altro errore, uscito con l'errore **del rinnovo**, token conservati (nessun secondo rinnovo);
    - se il token di accesso è già scaduto, uscito con l'errore del rinnovo e token conservati, come oggi.
16. I test dell'apertura che descrivono il comportamento di oggi con token ancora valido («rinnovo non disponibile all'apertura» in `siteAuthStore.test.ts` e «rinnovo all'apertura con too-many-requests» in `siteAuthTooManyRequests.test.ts`) cambiano per decisione di Niko (risposta del 08/12/2026): con il token valido descrivono l'ingresso dopo la lettura del profilo. Si aggiunge, se manca, il caso con il token già scaduto (uscito con l'errore). Prima falliscono, poi passano.

## Cosa vede il pilota
| Situazione | Cosa vede |
|---|---|
| Token in scadenza, rinnovo riuscito (una o più schede) | Niente di diverso: resta entrato, ticket e proteste partono. |
| Due schede aperte che rinnovano insieme | Entrambe restano entrate con il suo nome nel menu; un solo rinnovo. |
| Rinnovo non riuscito per un momento, token ancora valido | Niente di diverso: l'azione riesce con il token attuale. |
| Rinnovo non riuscito per un momento, token scaduto | Resta entrato (nome nel menu). L'azione mostra «Invio non riuscito: riprova tra poco.» (o il testo del caricamento) oppure «Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.»; i dati del modulo restano. Riprovando più tardi l'azione riesce. |
| Rinnovo rifiutato (accesso scaduto o revocato) | Uscito, con «L'accesso è scaduto: accedi di nuovo con Discord…», come oggi. |
| Non più nel server Discord | Uscito, con il messaggio di oggi. |
| Apertura con rinnovo non riuscito per un momento, token ancora valido | Entrato, come se il rinnovo non servisse. |
| Apertura con rinnovo non riuscito per un momento, token scaduto | Uscito con il messaggio del problema nel menu dell'account, come oggi; i token restano e una nuova apertura riprova. |

## Casi limite ed errori
- Scheda chiusa o bloccata mentre tiene il blocco: il browser libera il blocco da solo; l'altra scheda prosegue e rilegge i token.
- Richiesta di rinnovo che non arriva al server (rete assente): `discord-unavailable`, quindi passeggero.
- Server non aggiornato (`server-outdated`) o risposta inattesa (`unexpected`) nel rinnovo: passeggeri (oggi già non cancellano i token).
- Uscita in un'altra scheda durante l'attesa del blocco: criterio 3, uscito senza richiesta.
- Archiviazione del browser non disponibile: fuori ambito, comportamento di oggi.
- Più schede, ognuna con la sua pausa di 60 secondi (criterio 10): la pausa vale per scheda; il blocco evita comunque i rinnovi doppi.
- Permessi insufficienti: invariati (`not-guild-member`).

## Vincoli tecnici
- Nessuna dipendenza nuova: Web Locks API del browser. jsdom non la offre: nei test un `navigator.locks` finto, più i casi senza.
- La logica resta in `site/src/auth/siteAuthStore.ts` (eventuali funzioni pure in `site/src/auth/`): riguarda solo i token salvati nel browser, il server ricontrolla già ogni token e ogni rinnovo.
- Si simula solo `fetch` (come nei test di oggi): le chiamate passano davvero da `siteAuthApi.ts`.
- Nei test aspettare il dato che serve, senza alzare i timeout; i 60 secondi si provano con i timer finti.
- ★ Regole in `shared/`, ricontrollate dal server: no, regola solo del sito (gestione dei token nel browser); il server non cambia.
- ★ Testi in 4 lingue (it, en, fr, de): nessun testo nuovo, si riusano quelli di `too-many-requests` e `unavailable` di moduli e caricamenti.
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno.
- ★ README da aggiornare: sì, sezione del sito, punto «Troppe richieste» (oggi dice di riaprire la pagina dopo un minuto se succede durante il rinnovo): si resta entrati e basta riprovare l'azione.

## Impatto sul codice esistente
- `site/src/auth/siteAuthStore.ts`: rinnovo condiviso (promessa + blocco), esiti del rinnovo, nuova funzione per il token, pausa di 60 s, apertura.
- `site/src/auth/siteAuthStore.test.ts`, `site/src/auth/siteAuthTooManyRequests.test.ts`: test cambiati (criteri 6, 13, 14, 16) e nuovi.
- `site/src/components/DisconnectionTicketForm/DisconnectionTicketForm.tsx`, `site/src/components/ProtestForm/ProtestForm.tsx`, `site/src/components/ProtestVideoSection/ProtestVideoSection.tsx`, `site/src/pages/DisconnectionTicketPage.tsx`, `site/src/pages/ProtestPage.tsx`, `site/src/pages/ProtestDetailPage.tsx`: nuova funzione e niente uscita con `unavailable`; test nuovi dei componenti (oggi non ne hanno).
- Non cambiano: `site/src/notifications/createSiteNotificationStore.ts`, `site/src/pages/DisconnectionTicketDetailPage.tsx`, il riproduttore del video (usano `getFreshSiteAccessToken`).
- `README.md`: punto «Troppe richieste».
- `docs/plans/backlog.md`: voce «Rinnovo non disponibile durante l'uso» spuntata; `docs/plans/setup-workflow.md`: casella della Fase 9.

## Prova manuale (Niko)
In `site:dev:local` con `server:dev` avviato, entrati con Discord. I token stanno nel `localStorage` del sito, chiave `race-control-site-discord-tokens`; `expiresAt` (millisecondi) si cambia dagli strumenti per sviluppatori (Application → Local Storage). Nella scheda Network filtrare per `refresh`.

1. **Due schede, un solo rinnovo.** Aprire `/ticket` in due schede. In una impostare `expiresAt` a `Date.now() + 60 * 60 * 1000` (un'ora: sotto il giorno, quindi l'apertura rinnova). Ricaricare le due schede insieme (o una subito dopo l'altra). Atteso: in tutto **una sola** richiesta `refresh` (contare le due schede); entrambe mostrano il nome nel menu e il modulo del ticket; in `localStorage` ci sono i token nuovi; inviare un ticket da ciascuna scheda funziona (oppure aprire «I miei ticket»).
2. **Due schede, rinnovo durante l'uso.** Con le due schede aperte ed entrate, impostare `expiresAt` a `Date.now() + 60 * 1000` e, entro pochi secondi, avviare un'azione in tutte e due (es. aprire una protesta o inviare un ticket). Atteso: una sola richiesta `refresh`, nessuna scheda risulta uscita.
3. **Rinnovo non disponibile, token scaduto.** Con una scheda entrata su `/ticket` e il modulo compilato, impostare `expiresAt` a `Date.now() - 60 * 1000`, poi fermare `server:dev`. Inviare il ticket. Atteso: il nome resta nel menu, il modulo mostra «Invio non riuscito: riprova tra poco.» e i dati restano. Riavviare `server:dev`, aspettare un minuto e reinviare: il rinnovo riesce e il ticket parte.
4. **Apertura con rinnovo non disponibile.** Si prova con i test automatici (servirebbe il server su per il profilo e giù per il solo rinnovo); a mano basta ricaricare una pagina con `expiresAt` a un'ora e controllare che si entri (prova 1).
5. **Regressione.** Uscire e rientrare; con `expiresAt` lontano nessuna richiesta `refresh`.

## Domande aperte
- Nessuna. Decisioni di Niko (08/12/2026): blocco tra schede con Web Locks e promessa condivisa; nuovo tentativo alla richiesta successiva, senza timer; apertura inclusa, con autorizzazione a cambiare i test dell'apertura. La pausa di 60 secondi del criterio 10 e l'estensione dell'autorizzazione al test del criterio 14 sono proposte di questa spec, da confermare nella revisione della PR.
