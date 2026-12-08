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
6. La richiesta di rinnovo fatta dentro il blocco ha un **tempo massimo di 15 secondi** (costante con nome parlante), con un `AbortController` passato a `fetch`. Scaduto il tempo, la richiesta si interrompe, l'esito è **passeggero** (come `discord-unavailable`, criteri 8–11) e il blocco si libera: una richiesta appesa non ferma il rinnovo nelle altre schede, né le richieste in attesa nella stessa scheda. Lo stesso tempo massimo vale senza Web Locks (criterio 4).
7. Il test oggi segnato «SOSPETTO» in `site/src/auth/siteAuthStore.test.ts` («due richieste insieme con il token in scadenza: due rinnovi con lo stesso token di rinnovo») cambia per decisione di Niko: descrive un solo rinnovo. Con il codice di oggi deve fallire, con la correzione passare.

### Rinnovo non riuscito per un problema passeggero
8. Esiti del rinnovo:
   - **riuscito**: si salvano i nuovi token e il profilo, come oggi;
   - **rifiutato** (`invalid-grant`, `invalid-request`): token cancellati, uscito senza messaggio, come oggi;
   - **non più nel server Discord** (`not-guild-member`): token cancellati, uscito con il messaggio, come oggi;
   - **passeggero** (ogni altro codice: `discord-unavailable`, `too-many-requests`, `server-outdated`, `unexpected`): i token restano e **lo stato resta «entrato»**.
9. Nuova funzione dello store per chi deve fare una richiesta (es. `getSiteAccessToken()`), con esito:
   - `{ status: 'ready', accessToken }`;
   - `{ status: 'signed-out' }`: non si è entrati, mancano i token o il rinnovo è stato rifiutato;
   - `{ status: 'unavailable', problem: 'too-many-requests' | 'unavailable' }`: rinnovo passeggero non riuscito e token di accesso già scaduto. `problem` è `too-many-requests` solo con quel codice, `unavailable` per gli altri passeggeri: sono i nomi che moduli e pagine usano già, con i loro testi.
10. Rinnovo passeggero non riuscito durante l'uso:
   - se il token di accesso salvato **non è ancora scaduto** (`expiresAt > adesso`), l'esito è `ready` con quel token: la richiesta parte e riesce;
   - se è già scaduto, l'esito è `unavailable`;
   - in entrambi i casi lo stato resta «entrato» e i token non cambiano.
11. Quando si riprova: alla prossima richiesta che chiede il token, senza timer. Dopo un rinnovo passeggero non riuscito, però, per **60 secondi** quella scheda non ne avvia un altro (il limite di frequenza dura un minuto e le notifiche chiedono il token ogni 10 secondi): nel frattempo l'esito segue il criterio 10 senza chiamare il server. Passati i 60 secondi, la richiesta successiva riprova il rinnovo.
12. `getFreshSiteAccessToken()` resta, con la firma di oggi (`string | null`): restituisce il token se l'esito è `ready`, altrimenti `null`, e non cambia mai lo stato da sola. La usano solo i punti dove `null` non fa uscire (notifiche, riproduttore del video, dettaglio del ticket).
13. Moduli e pagine che oggi, con `null`, chiamano `endExpiredSiteSession()` passano alla nuova funzione e con `unavailable` **non** fanno uscire il pilota:
    - invio del ticket (`DisconnectionTicketForm`) e della protesta (`ProtestForm`), aggiunta del link YouTube (`ProtestVideoSection`): mostrano l'errore `too-many-requests` o `unavailable` del modulo, i dati scritti restano;
    - caricamento del video dalla pagina della protesta (`ProtestVideoSection`): problema `unavailable` del video;
    - lettura dell'equipaggio nelle pagine Ticket e Protesta (`DisconnectionTicketPage`, `ProtestPage`): problema `too-many-requests` o `unavailable` del caricamento, con i testi che esistono già;
    - dettaglio della protesta (`ProtestDetailPage`): si comporta come per gli altri errori passeggeri di oggi (vedi Fuori ambito), senza uscire.
    Con `signed-out` tutti continuano a chiamare `endExpiredSiteSession()` come oggi.
14. Il test oggi segnato «SOSPETTO» in `site/src/auth/siteAuthStore.test.ts` («rinnovo non disponibile: null e uscito con l'errore, ma i token restano») cambia per decisione di Niko: con il token di accesso non ancora scaduto descrive l'esito `ready` con il vecchio token e lo stato «entrato». Si aggiunge il caso con il token già scaduto (`unavailable`, stato «entrato»). Con il codice di oggi devono fallire, con la correzione passare.
15. Il test «rinnovo prima di una richiesta con too-many-requests» di `site/src/auth/siteAuthTooManyRequests.test.ts` descrive lo stesso comportamento rimandato (criterio 9 di `protezione-sovraccarico`): cambia allo stesso modo, nell'ambito dell'autorizzazione di Niko.

### Rinnovo all'apertura del sito
16. All'apertura, con token a meno di un giorno dalla scadenza e rinnovo passeggero non riuscito:
    - se il token di accesso non è ancora scaduto, si rilegge il profilo (con i tentativi di oggi, `fetchProfileWithRetry`) e, se arriva, il pilota **entra**; il rinnovo si riprova alla prima richiesta, con la pausa del criterio 11;
    - se il profilo dà `not-guild-member`, token cancellati e messaggio, come oggi;
    - se il profilo dà `invalid-grant` o un altro errore, uscito con l'errore **del rinnovo**, token conservati (nessun secondo rinnovo);
    - se il token di accesso è già scaduto, uscito con l'errore del rinnovo e token conservati, come oggi.
17. I test dell'apertura che descrivono il comportamento di oggi con token ancora valido («rinnovo non disponibile all'apertura» in `siteAuthStore.test.ts` e «rinnovo all'apertura con too-many-requests» in `siteAuthTooManyRequests.test.ts`) cambiano per decisione di Niko (risposta del 08/12/2026): con il token valido descrivono l'ingresso dopo la lettura del profilo. Si aggiunge, se manca, il caso con il token già scaduto (uscito con l'errore). Prima falliscono, poi passano.

## Cosa vede il pilota
| Situazione | Cosa vede |
|---|---|
| Token in scadenza, rinnovo riuscito (una o più schede) | Niente di diverso: resta entrato, ticket e proteste partono. |
| Due schede aperte che rinnovano insieme | Entrambe restano entrate con il suo nome nel menu; un solo rinnovo. |
| Rinnovo non riuscito per un momento (anche senza risposta entro 15 secondi), token ancora valido | Niente di diverso: l'azione riesce con il token attuale. |
| Rinnovo non riuscito per un momento, token scaduto | Resta entrato (nome nel menu). L'azione mostra «Invio non riuscito: riprova tra poco.» (o il testo del caricamento) oppure «Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.»; i dati del modulo restano. Riprovando più tardi l'azione riesce. |
| Rinnovo rifiutato (accesso scaduto o revocato) | Uscito, con «L'accesso è scaduto: accedi di nuovo con Discord…», come oggi. |
| Non più nel server Discord | Uscito, con il messaggio di oggi. |
| Apertura con rinnovo non riuscito per un momento, token ancora valido | Entrato, come se il rinnovo non servisse. |
| Apertura con rinnovo non riuscito per un momento, token scaduto | Uscito con il messaggio del problema nel menu dell'account, come oggi; i token restano e una nuova apertura riprova. |

## Casi limite ed errori
- Scheda chiusa o bloccata mentre tiene il blocco: il browser libera il blocco da solo; l'altra scheda prosegue e rilegge i token.
- Richiesta di rinnovo che non arriva al server (rete assente): `discord-unavailable`, quindi passeggero.
- Richiesta di rinnovo che non risponde: dopo 15 secondi si interrompe (criterio 6); una risposta che arrivasse dopo non conta. Il server può aver già rinnovato i token: l'esito resta passeggero, e se il token di rinnovo salvato non vale più il rinnovo successivo è rifiutato e il pilota esce, come per un accesso scaduto.
- Server non aggiornato (`server-outdated`) o risposta inattesa (`unexpected`) nel rinnovo: passeggeri (oggi già non cancellano i token).
- Uscita in un'altra scheda durante l'attesa del blocco: criterio 3, uscito senza richiesta.
- Archiviazione del browser non disponibile: fuori ambito, comportamento di oggi.
- Più schede, ognuna con la sua pausa di 60 secondi (criterio 11): la pausa vale per scheda; il blocco evita comunque i rinnovi doppi.
- Permessi insufficienti: invariati (`not-guild-member`).

## Vincoli tecnici
- Nessuna dipendenza nuova: Web Locks API e `AbortController` del browser. jsdom non la offre: nei test un `navigator.locks` finto, più i casi senza.
- La logica resta in `site/src/auth/siteAuthStore.ts` (eventuali funzioni pure in `site/src/auth/`): riguarda solo i token salvati nel browser, il server ricontrolla già ogni token e ogni rinnovo.
- Si simula solo `fetch` (come nei test di oggi): le chiamate passano davvero da `siteAuthApi.ts`.
- Nei test aspettare il dato che serve, senza alzare i timeout; i 60 secondi e i 15 secondi si provano con i timer finti.
- ★ Regole in `shared/`, ricontrollate dal server: no, regola solo del sito (gestione dei token nel browser); il server non cambia.
- ★ Testi in 4 lingue (it, en, fr, de): nessun testo nuovo, si riusano quelli di `too-many-requests` e `unavailable` di moduli e caricamenti.
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno.
- ★ README da aggiornare: sì, sezione del sito, punto «Troppe richieste» (oggi dice di riaprire la pagina dopo un minuto se succede durante il rinnovo): si resta entrati e basta riprovare l'azione.

## Impatto sul codice esistente
- `site/src/auth/siteAuthStore.ts`: rinnovo condiviso (promessa + blocco), tempo massimo di 15 s, esiti del rinnovo, nuova funzione per il token, pausa di 60 s, apertura.
- `site/src/auth/siteAuthApi.ts`: `refreshSiteSession` (e `callSiteAuth`) accetta un `AbortSignal` facoltativo; la richiesta interrotta dà `discord-unavailable` come le altre che non arrivano al server.
- `site/src/auth/siteAuthStore.test.ts`, `site/src/auth/siteAuthTooManyRequests.test.ts`: test cambiati (criteri 7, 14, 15, 17) e nuovi.
- `site/src/components/DisconnectionTicketForm/DisconnectionTicketForm.tsx`, `site/src/components/ProtestForm/ProtestForm.tsx`, `site/src/components/ProtestVideoSection/ProtestVideoSection.tsx`, `site/src/pages/DisconnectionTicketPage.tsx`, `site/src/pages/ProtestPage.tsx`, `site/src/pages/ProtestDetailPage.tsx`: nuova funzione e niente uscita con `unavailable`; test nuovi dei componenti (oggi non ne hanno).
- Non cambiano: `site/src/notifications/createSiteNotificationStore.ts`, `site/src/pages/DisconnectionTicketDetailPage.tsx`, il riproduttore del video (usano `getFreshSiteAccessToken`).
- `README.md`: punto «Troppe richieste».
- `docs/plans/backlog.md`: voce «Rinnovo non disponibile durante l'uso» spuntata; `docs/plans/setup-workflow.md`: casella della Fase 9.

## Prova manuale (Niko)
Sul **sito online**, con il proprio account Discord, **dopo la pubblicazione** del sito con i tre task uniti (prima il sito online ha ancora il comportamento di oggi). In locale l'accesso con Discord non è disponibile finché manca la fase 3b.

Sono dati veri: si fanno **solo letture**. Nessun invio di ticket, proteste, video o link YouTube; per verificare che il token funzioni basta che si carichino le liste «Ticket del tuo equipaggio» (pagina Ticket di disconnessione, `/ticket-disconnessione`) e «Proteste del tuo equipaggio» (pagina Protesta, `/protesta`).

Strumenti per sviluppatori (F12), in ogni scheda usata:
- **Application → Local Storage →** origine del sito, chiave `race-control-site-discord-tokens`: è un JSON con `expiresAt` in millisecondi. Si può cambiare il valore a mano oppure dalla Console, es. per «tra un'ora»:
  ```js
  const key = 'race-control-site-discord-tokens'; const tokens = JSON.parse(localStorage.getItem(key)); tokens.expiresAt = Date.now() + 60 * 60 * 1000; localStorage.setItem(key, JSON.stringify(tokens));
  ```
  Per gli altri casi cambia solo `60 * 60 * 1000` (es. `2 * 60 * 1000` per due minuti, `- 60 * 1000` per «scaduto da un minuto»).
- **Network**: filtro `refresh`, «Preserve log» attivo. Gli strumenti vanno aperti **prima** dell'azione, altrimenti la richiesta non compare. La modalità **Offline** si sceglie dal menu della limitazione di rete (vale solo per quella scheda).

Le pagine del sito si caricano a pezzi: offline si può passare solo a pagine già aperte almeno una volta online. Per questo, nelle prove offline, si aprono prima le due pagine e ci si sposta con i link del sito, senza ricaricare.

1. **Due schede, un solo rinnovo all'apertura** (task 1). Aprire `/ticket-disconnessione` in due schede, entrati, con gli strumenti aperti in entrambe. Impostare `expiresAt` a tra un'ora (sotto il giorno: l'apertura rinnova). Ricaricare le due schede una subito dopo l'altra.
   - Atteso: **una sola** richiesta `refresh` contando le due schede (risposta 200); entrambe mostrano il nome nel menu e la lista «Ticket del tuo equipaggio»; in Local Storage `refreshToken` è cambiato ed `expiresAt` è avanti di giorni.
2. **Due schede, rinnovo durante l'uso** (task 1). Due **finestre** affiancate (le notifiche si aggiornano ogni 10 secondi solo nelle schede visibili), una su `/ticket-disconnessione` e una su `/protesta`, entrati. Impostare `expiresAt` a tra un minuto (sotto i 5 minuti: le richieste rinnovano) e aspettare 20 secondi.
   - Atteso: una sola richiesta `refresh` (200) contando le due finestre; nessuna risulta uscita; spostandosi con i link tra Ticket e Protesta le liste si caricano.
3. **Offline, token ancora valido** (task 2). Una scheda entrata su `/ticket-disconnessione`. Impostare `expiresAt` a tra due minuti, poi Network → **Offline**, e aspettare 20 secondi.
   - Atteso: il nome resta nel menu, non compare «Accedi con Discord»; in Network un solo tentativo `refresh` fallito, e nessun altro per un minuto (pausa di 60 secondi); `refreshToken` in Local Storage non cambia.
   - Tornare **Online** e aspettare: passato il minuto, al successivo aggiornamento delle notifiche parte un `refresh` con risposta 200 ed `expiresAt` va avanti di giorni.
4. **Offline, token scaduto** (task 3). Online, entrati: aprire `/protesta`, poi con il link del sito `/ticket-disconnessione`. Impostare `expiresAt` a scaduto da un minuto, poi **Offline**. Con il link del sito tornare alla pagina Protesta.
   - Atteso: il nome resta nel menu; al posto dell'equipaggio la pagina mostra «Impossibile leggere il tuo equipaggio: riprova tra poco.», non l'invito ad accedere; i token in Local Storage non cambiano.
   - Tornare **Online**, aspettare un minuto e spostarsi con i link sulla pagina Ticket: parte un `refresh` (200), l'equipaggio e la lista dei ticket si caricano.
5. **Rinnovo senza risposta** (task 1, facoltativa). Network → limitazione → «Add…»: profilo personalizzato con latenza di 20 000 ms, poi sceglierlo. Impostare `expiresAt` a tra due minuti e aspettare l'aggiornamento delle notifiche.
   - Atteso: dopo 15 secondi la richiesta `refresh` risulta interrotta («canceled»); il nome resta nel menu. Togliere la limitazione: dopo la pausa di un minuto il rinnovo riesce.
6. **Regressione** (task 3). Con `expiresAt` lontano, spostarsi tra le pagine: nessuna richiesta `refresh`. «Esci» e poi «Accedi con Discord»: si rientra e le liste si caricano.

## Domande aperte
- Nessuna. Decisioni di Niko (08/12/2026): blocco tra schede con Web Locks e promessa condivisa; nuovo tentativo alla richiesta successiva, senza timer, con la pausa di 60 secondi per scheda (criterio 11); apertura inclusa, con autorizzazione a cambiare i test dell'apertura e il test del criterio 15; tempo massimo di 15 secondi per la richiesta di rinnovo (criterio 6).
