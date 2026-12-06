# Spec: returnTo accetta solo indirizzi del sito

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, seconda correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Dopo l'accesso con Discord il sito riporta il pilota alla pagina da cui era partito (`returnTo`, salvato in `sessionStorage` all'inizio dell'accesso). Il controllo di oggi guarda solo i primi caratteri del testo. Lo rendiamo più solido: `returnTo` accetta solo percorsi interni del sito, letti come li legge il browser; tutto il resto riporta alla pagina iniziale `/`.

## Fuori ambito
- Il resto del flusso di accesso (PKCE, `state`, scambio del codice, rinnovo, uscita) e gli altri comportamenti «SOSPETTO» del backlog.
- Il valore predefinito di `returnTo` in `signInWithDiscord` (oggi `pathname + search`, senza `#…`): non cambia.
- Il controllo del `redirectUri` nel server (`isAllowedRedirect` in `server/src/siteAuth/siteDiscordAuth.ts`) e l'accesso dell'app desktop.
- Testi, pagine e stile della pagina di ritorno.

## User story
Come pilota sul sito voglio tornare, dopo l'accesso con Discord, alla pagina del sito da cui sono partito, e mai su un altro sito, per mandare ticket e proteste senza rischi.

## Criteri di accettazione
1. Dato un `returnTo` che è un percorso interno del sito (comincia con una sola `/`), anche con query e `#…` (es. `/proteste/7?tab=video`, `/gare/3?giro=2#giro-5`), quando l'accesso riesce, allora `completeSignIn` restituisce quel percorso (percorso + query + `#…`) e la pagina di ritorno ci porta.
2. Il percorso restituito si ricava da `new URL(returnTo, location.origin)`: si accetta solo se l'origine risultante è quella del sito, e si usa `pathname + search + hash` dell'indirizzo così letto (mai il testo originale).
3. Dato un `returnTo` che contiene una barra rovesciata `\` in qualsiasi punto, allora si torna a `/`.
4. Dato un `returnTo` che contiene un carattere di controllo (codici da U+0000 a U+001F e U+007F, compresi tabulazione, a capo e ritorno a capo), allora si torna a `/`.
5. Dato un `returnTo` che non comincia con `/`, o comincia con `//`, allora si torna a `/`. Questo comprende gli indirizzi assoluti verso altri domini (`http://…`, `https://…`), gli schemi diversi da http/https (es. `javascript:…`), i percorsi relativi (`proteste`) e il testo vuoto.
6. In ogni caso di rifiuto l'accesso resta riuscito: token salvati, stato «entrato», risultato `{ isSuccess: true, returnTo: '/' }`. Cambia solo la pagina di arrivo.
7. Il test oggi segnato «SOSPETTO» sulla barra rovesciata in `site/src/auth/siteAuthStore.test.ts` (caso `/\…`) cambia per decisione di Niko: descrive il comportamento corretto (ritorno a `/`). Con il codice di oggi deve fallire, con la correzione passare.

## Casi limite ed errori
- Testo vuoto o mancante nel tentativo salvato: `/` (come oggi).
- Percorso interno con `.` o `..` (es. `/gare/../ticket`): si accetta il percorso come lo normalizza `new URL` (`/ticket`), sempre interno al sito.
- `%5C` (barra rovesciata codificata) nel percorso: resta un carattere del percorso, il browser non lo legge come `/`; si accetta come percorso interno.
- `new URL` che non riesce a leggere il testo: `/`.
- Servizio esterno non raggiungibile, permessi: non cambiano, se ne occupa il resto di `completeSignIn`.

## Vincoli tecnici
- Nessuna dipendenza nuova: `URL` del browser (e di jsdom nei test).
- Il controllo resta nel sito: `returnTo` non passa mai dal server, che quindi non ha nulla da ricontrollare.
- La funzione di controllo è pura (testo e origine in ingresso, percorso in uscita), in `site/src/auth/`, e `completeSignIn` la usa al posto della condizione di oggi.
- ★ Regole in `shared/`, ricontrollate dal server: no, regola solo del sito (vedi sopra).
- ★ Testi in 4 lingue (it, en, fr, de): nessun testo nuovo.
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno.
- ★ README da aggiornare: no (nessun cambiamento visibile per chi usa il sito in modo normale).

## Impatto sul codice esistente
- `site/src/auth/siteAuthStore.ts`: `completeSignIn` usa la nuova funzione per `returnTo`.
- Nuovo file in `site/src/auth/` con la funzione di controllo (o funzione non esportata nello stesso file, se resta di poche righe).
- `site/src/auth/siteAuthStore.test.ts`: tabella «pagina di ritorno» con i casi nuovi e il caso «SOSPETTO» corretto.
- `docs/plans/setup-workflow.md`: casella della Fase 9 spuntata a lavoro finito.
- `site/src/pages/DiscordCallbackPage.tsx` non cambia: continua a usare `result.returnTo`.

## Prova manuale (Niko)
In `site:dev:local` (con `server:dev` avviato):
1. Aprire una protesta o la pagina dei ticket da usciti, premere «Accedi con Discord»: dopo l'accesso si torna a quella pagina.
2. Da una pagina con query (es. l'elenco gare con un filtro) fare l'accesso dal menu dell'account: si torna alla stessa pagina con lo stesso filtro.

## Domande aperte
- Nessuna.
