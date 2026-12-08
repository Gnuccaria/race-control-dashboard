# Spec: capability HTTP ristretta e intestazioni di sicurezza del sito

★ = controllo specifico di questo progetto, da compilare sempre.

Fase 9 di `docs/plans/setup-workflow.md`, quarta correzione di sicurezza (advisory privato). Il repository è pubblico: spec, piano, commit e PR descrivono il miglioramento, i dettagli restano nell'advisory.

## Obiettivo
Ridurre al minimo indispensabile ciò che app e sito possono raggiungere o caricare:
- l'app desktop può fare chiamate HTTP solo verso l'API di Discord e verso **l'indirizzo esatto** del nostro server, non più verso qualunque `*.workers.dev`;
- il sito pubblico dichiara al browser da dove può caricare script, stili, immagini, video e frame (Content-Security-Policy), che non può essere incorporato in altri siti e come trattare tipi di file e referrer.

## Fuori ambito
- La CSP dell'app in `src-tauri/tauri.conf.json` (`app.security.csp`): è già ristretta e non cambia.
- Lo script del tema in linea di `index.html` dell'app: Tauri aggiunge da solo gli hash degli script in linea dell'app.
- I permessi `opener`, `updater`, `process` e quelli della finestra in `default.json`: non cambiano. L'aggiornamento automatico non passa dalla capability HTTP: ha l'indirizzo in `plugins.updater.endpoints`.
- Un endpoint per ricevere le segnalazioni della CSP (`report-uri`/`report-to`): le violazioni si guardano nella console del browser.
- Altre intestazioni (`Strict-Transport-Security`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-Frame-Options`): annotate come suggerimenti nel backlog, non in questo lavoro.
- Domini personalizzati: oggi sito e server hanno solo l'indirizzo `workers.dev`.
- Il rilascio dell'app e i deploy: si fanno a parte, su richiesta di Niko (vedi «Impatto su rilascio e firma»).

## User story
- Come Organizzazione, Direttore Gara o Commissario voglio che l'app installata parli solo con Discord e con il nostro server, così un'app manomessa nei contenuti non può mandare dati altrove.
- Come pilota sul sito voglio che le pagine carichino solo le risorse previste (sito stesso, avatar di Discord, video di YouTube) e non possano essere incorporate in altri siti.

## Risorse esterne usate oggi (verificate nel codice)
| Dove | Risorsa | Origine | Direttiva |
|---|---|---|---|
| App | chiamate HTTP (plugin `http` di Tauri) | `https://discord.com/api/*`, server in `VITE_CREW_API_URL` | capability |
| App e sito | avatar | `https://cdn.discordapp.com` | `img-src` |
| App e sito | video YouTube incorporato | `https://www.youtube-nocookie.com/embed/…` (iframe) | `frame-src` |
| App e sito | video della protesta caricato | scaricato con `fetch`/XHR e mostrato come `blob:` | `media-src` |
| App e sito | font Saira | `@fontsource-variable/saira`, inclusi nella build | `font-src 'self'` |
| App e sito | icone piccole incluse dalla build (es. logo Discord nella maschera CSS) | possono diventare `data:` | `img-src data:` |
| Sito | API (`/public/…`), caricamento video (XHR) | stesso indirizzo (`API_BASE_URL = ''`) | `connect-src 'self'` |
| Sito | referto PDF | stesso indirizzo, incorporato con `<object>` | `object-src 'self'`; sul PDF `frame-ancestors 'self'` |
| Sito | accesso con Discord | redirect verso `https://discord.com/oauth2/authorize` | navigazione: la CSP non la limita |
| Sito | tema chiaro/scuro prima del primo disegno | **script in linea** in `site/index.html` | da spostare in un file (criterio 9) |
| App | mappe dei circuiti (`gt-engine.com`) | solo link aperti nel browser | nessuna |

Nessuno script, foglio di stile o font da altri domini; nessun `eval`. Gli stili in linea di React (`style={…}`) passano dal CSSOM e non sono limitati da `style-src`.

## Criteri di accettazione

### Capability HTTP dell'app
1. In `src-tauri/capabilities/default.json` il permesso `http:default` consente **esattamente** `https://discord.com/api/*` e `https://race-control-api.race-control-dashboard.workers.dev/*`. Nessun carattere jolly nel nome del server, nessun `http://`, nessun server locale. La `description` del file lo dice.
2. `src-tauri/tauri.local.conf.json` non cambia: solo `desktop:dev:local` aggiunge `http://127.0.0.1:8787/*`.
3. Quando l'app si collega a un server che non è locale (build dell'installer, `desktop:dev:online`, `npm run dev`), `vite.config.ts` confronta l'**origine** di `VITE_CREW_API_URL` (schema, host e porta, letti con `new URL`) con le origini consentite da `default.json`, Discord escluso. Se non coincidono si ferma subito con un messaggio in italiano: aggiornare la capability con una PR oppure correggere `VITE_CREW_API_URL` (`.env.production` o la variabile di GitHub Actions).
4. Con il server locale (`desktop:dev:local`, `127.0.0.1:8787`) il controllo del criterio 3 non si applica, e restano validi i controlli di oggi (installer mai verso server locali).
5. Test in `scripts/configGuards.test.mjs`, **aggiunti** senza modificare quelli esistenti:
   - `default.json` contiene esattamente le due URL del criterio 1;
   - la build si ferma con un'origine diversa (altro sottodominio `workers.dev`, `http://` al posto di `https://`, porta diversa);
   - la build passa con l'origine giusta, anche se scritta con la `/` finale o in maiuscolo.

### Intestazioni del sito: pagine e file statici
6. Ogni risposta degli asset statici serviti dal Worker (pagine, ritorno della single-page application su `/gare/…`, JS, CSS, font) ha:
   - `X-Content-Type-Options: nosniff`;
   - `Referrer-Policy: strict-origin-when-cross-origin`. Non `no-referrer`, perché l'embed di YouTube richiede il referrer per funzionare;
   - la CSP delle pagine (criterio 7): nella fase 1 come `Content-Security-Policy-Report-Only`, nella fase 2 come `Content-Security-Policy`.
7. La CSP delle pagine è:
   `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://cdn.discordapp.com; font-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-src https://www.youtube-nocookie.com; object-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
8. Le intestazioni stanno in `site/public/_headers`, che Vite copia in `site/dist` e gli asset statici di Workers applicano. In sviluppo (`site:dev`, `site:dev:local`) Vite non le applica, e va bene così: la prova vera è quella con `server:dev` (vedi «Verifica della CSP»).
9. Lo script del tema esce da `site/index.html` e va in `site/public/theme-init.js`, caricato con `<script src="/theme-init.js"></script>` nello stesso punto dell'`<head>`, sincrono (senza `defer` né `type="module"`). Comportamento invariato: la modalità notte scelta si applica prima del primo disegno. Un test controlla che `site/index.html` non contenga script in linea.

### Intestazioni del sito: risposte del Worker
10. Ogni risposta prodotta dal codice del Worker (rotte di `run_worker_first`: JSON, errori, 204, 304, PDF, pagina HTML «troppe richieste») ha `X-Content-Type-Options: nosniff` e la stessa `Referrer-Policy`, più una CSP (stessa fase del criterio 6) che dipende dalla rotta:
    - referto PDF `/public/races/:id/report.pdf`: solo `frame-ancestors 'self'`, perché il sito lo incorpora con `<object>`;
    - la pagina 429 del referto: `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'`. Ha uno stile in linea e compare nello stesso `<object>`;
    - tutte le altre: `default-src 'none'; frame-ancestors 'none'`.
11. Le intestazioni si aggiungono in **un solo punto**, all'uscita del gestore delle richieste, non in ogni gestore. Non sostituiscono quelle già presenti (`Cache-Control`, `ETag`, `Retry-After`, `Content-Disposition`, `X-Report-Cache`). Anche le risposte con intestazioni non modificabili ricevono le intestazioni, ricreando la `Response`.
12. Valori e nome dell'intestazione CSP (Report-Only o bloccante) stanno in un modulo del server (es. `server/src/http/securityHeaders.ts`), con il nome in una costante esportata (es. `CSP_HEADER_NAME`). Un test del server legge `site/public/_headers` e fallisce se nome dell'intestazione, CSP delle pagine, `nosniff` o `Referrer-Policy` non coincidono con quel modulo. Tutti i test (questo e quelli delle risposte del Worker) leggono il nome dell'intestazione CSP da quella costante e non lo scrivono mai per esteso, così il passaggio alla fase 2 non tocca nessun test.

### Fasi
13. **Fase 1 (Report-Only)**: tutto quanto sopra con `Content-Security-Policy-Report-Only`. Niko pubblica e prova il sito online (vedi «Verifica della CSP»).
14. **Fase 2 (bloccante)**: si passa solo quando, sul sito pubblicato in fase 1 e dopo almeno un weekend di gara, Niko ha trovato **zero avvisi CSP** in tutte le pagine dell'elenco di «Verifica della CSP» (punto 3), sia su Chrome sia su Firefox. Allora il nome dell'intestazione diventa `Content-Security-Policy`: cambiano solo la costante del modulo del server e `site/public/_headers`, nessun test (criterio 12). Le direttive cambiano solo se la fase 1 ha mostrato una violazione legittima, e ogni cambio va scritto in questa spec.
    - **Cambio del 7/12/2026 (deciso da Niko)**: senza gare in programma, al posto del weekend di gara vale una prova completa simulata. Niko l'ha fatta il 7/12/2026 sul sito pubblicato in fase 1 (Report-Only), con Chrome e con Firefox: tutte le pagine dell'elenco di «Verifica della CSP» (punto 3), accesso e uscita con Discord compresi, **zero avvisi CSP**. In locale ha verificato le pagine pubbliche; l'accesso in locale non si può provare senza la Fase 3b di `docs/plans/setup-workflow.md` (server e bot di prova). Direttive invariate: la prova non ha mostrato violazioni legittime.

## Casi limite ed errori
- `VITE_CREW_API_URL` con percorso, `/` finale o maiuscole: si confronta solo l'origine normalizzata da `new URL`.
- `VITE_CREW_API_URL` non leggibile come URL: la build si ferma con lo stesso messaggio del criterio 3.
- La variabile `VITE_CREW_API_URL` di GitHub Actions diversa dalla capability: la compilazione dell'installer si ferma prima della firma, senza chiedere l'approvazione.
- Server non raggiungibile o URL non consentito nell'app: il plugin HTTP di Tauri rifiuta la richiesta e l'app mostra l'errore di server non raggiungibile già esistente (nessun testo nuovo).
- Violazione della CSP nella fase 1: nessun blocco, solo un avviso in console. Nella fase 2 la risorsa non si carica.
- `frame-ancestors` vale anche per `<object>`: per questo il PDF e la sua pagina 429 hanno `'self'` e non `'none'`.
- Il PDF aperto direttamente (link «apri» o download) non cambia: la CSP del PDF limita solo chi lo incorpora.
- Il browser non applica `frame-ancestors` dentro un `<meta>`, quindi la CSP non va messa in `<meta>`: solo intestazioni.
- Il ritorno da Discord (`/accesso/discord`, pagina del sito) segue la CSP delle pagine. Lo scambio del codice passa da `/public/discord/…`, sullo stesso indirizzo.

## Vincoli tecnici
- Nessuna dipendenza nuova (nessun Playwright nel progetto: la prova nel browser è manuale).
- Non modificare i test esistenti di `scripts/configGuards.test.mjs`: si aggiungono test nuovi.
- `run_worker_first` non cambia: le pagine restano servite dagli asset statici, senza invocazioni del Worker in più.
- ★ Regole in `shared/`, ricontrollate dal server: no. Non sono regole di convalida o calcolo: capability e build valgono per l'app, le intestazioni le mette il server.
- ★ Testi in 4 lingue (it, en, fr, de): nessun testo visibile nuovo. Il messaggio di `vite.config.ts` è per lo sviluppatore, in italiano come gli altri dello stesso file.
- ★ Schema del database: migrazione nuova? no.
- ★ Endpoint nuovi: nessuno; nessun prefisso nuovo in `run_worker_first`.
- ★ README da aggiornare: no (niente di visibile per chi usa app e sito).

## Impatto sul codice esistente
- `src-tauri/capabilities/default.json`: URL esatto del server.
- `vite.config.ts` (ed eventuale funzione di controllo in `scripts/` accanto a quelle di oggi): controllo dell'origine.
- `scripts/configGuards.test.mjs`: test nuovi.
- `site/index.html`, nuovo `site/public/theme-init.js`, nuovo `site/public/_headers`.
- Nuovo `server/src/http/securityHeaders.ts`; `server/src/index.ts` o `server/src/app.ts` per applicarlo all'uscita; test nuovi in `server/test/`.
- Documenti: `docs/architettura.md` (riga della capability e intestazioni del sito), `docs/rilascio.md` (cambio di indirizzo del server = PR sulla capability + variabile di GitHub), `docs/plans/setup-workflow.md` (Fase 9).

## Verifica della CSP

### In locale
Il sito con le intestazioni vere si prova solo servito da wrangler, non con Vite:
1. `npm run site:build`, poi `npm run server:dev` (e `npm run seed:local` se il database locale è vuoto); aprire `http://127.0.0.1:8787`.
2. Intestazioni, da terminale:
   - `curl -sI http://127.0.0.1:8787/` e `curl -sI http://127.0.0.1:8787/gare/1`: CSP delle pagine, `nosniff`, `Referrer-Policy`;
   - `curl -sI` su un file di `/assets/…` (nome preso da `site/dist/assets`): stesse intestazioni;
   - `curl -sI http://127.0.0.1:8787/public/races`: CSP `default-src 'none'; frame-ancestors 'none'`;
   - `curl -sI "http://127.0.0.1:8787/public/races/1/report.pdf?lang=it"`: `frame-ancestors 'self'`, con `ETag` e `Cache-Control` invariati.
3. Nel browser, con gli strumenti per sviluppatori aperti (console e scheda Rete, «Preserve log» attivo), passare da: pagina iniziale, una gara, il referto PDF incorporato, la modalità notte (ricaricare la pagina: nessun lampo di tema chiaro), l'accesso con Discord (applicazione di prova), un ticket, una protesta con link YouTube e una con video caricato, la campanella delle notifiche (apertura dell'elenco e di una notifica), l'uscita dall'account.
4. Come si vede che la CSP blocca o blocherebbe qualcosa:
   - fase 1: in console un avviso che comincia con `[Report Only] Refused to load …` e nomina la direttiva;
   - fase 2: in console `Refused to load … because it violates the following Content Security Policy directive: …`, e nella scheda Rete la richiesta con stato `(blocked:csp)`;
   - in alternativa, prima di navigare, si può incollare in console `document.addEventListener('securitypolicyviolation', (e) => console.warn(e.effectiveDirective, e.blockedURI))`.
5. Atteso: nessun avviso CSP in nessuna delle pagine del punto 3.

### Dopo la pubblicazione
- Fase 1: Niko pubblica (`npm run deploy`, con la sua conferma) e ripete i punti 2–5 sull'indirizzo online, con Chrome, Firefox e, se possibile, Safari su un telefono. Dopo almeno un weekend di gara ripete il giro del punto 3 su Chrome e Firefox: è la condizione per la fase 2 (criterio 14; vedi il cambio del 7/12/2026, prova simulata al posto del weekend di gara). Senza un endpoint di segnalazione, le violazioni nei browser dei piloti non si vedono: si vedono solo nelle prove di Niko.
- Fase 2: dopo la pubblicazione della CSP bloccante, ripetere la stessa prova. Se qualcosa non funziona: PR che ripristina temporaneamente `Content-Security-Policy-Report-Only` e nuovo deploy.

## Prova dell'app con la capability ristretta
Nel container Tauri non compila: qui si verificano solo i test di `configGuards` e la CI. La CI esegue `cargo test` perché cambia `src-tauri/`, e la build di Tauri controlla le capability.
1. **`desktop:dev:local`** (sul PC di Niko): accesso con Discord, elenchi di equipaggi, gare e ticket, una protesta con video e una con YouTube. Tutto come prima: capability `default` più quella locale.
2. **`desktop:dev:online`** (dati veri, solo letture): accesso, elenchi, apertura di una protesta con video e una con YouTube. Se un URL non è consentito, il plugin HTTP rifiuta la richiesta: l'app mostra l'errore del server non raggiungibile, e nella console degli strumenti per sviluppatori della finestra (tasto destro → Ispeziona, solo in sviluppo) compare l'errore del plugin con l'URL rifiutato.
3. **Installer**: dopo l'unione su `main`, Actions → «Installer desktop» → Run workflow da `main` (solo prova, nessuna release; firma con approvazione di Niko). Niko installa l'installer di prova dagli artifact sul suo PC e ripete il punto 2.

## Impatto su rilascio e firma
- La capability è compilata nell'app: vale solo per gli installer e gli aggiornamenti nuovi. Le app già installate mantengono il permesso di oggi finché non si aggiornano, cosa che avviene da sola al primo avvio dopo il rilascio.
- Il rilascio è separato da questo piano e si fa su richiesta di Niko con `/rilascio` (versione di patch, PR, tag creato da Niko).
- La firma non cambia: stessa chiave, stessa chiave pubblica, stesso workflow, stessa approvazione nell'environment `firma-rilascio`.
- Nuovo vincolo: la variabile `VITE_CREW_API_URL` di GitHub Actions deve avere la stessa origine della capability, altrimenti la compilazione si ferma (prima della firma). Cambiare l'indirizzo del server richiede quindi una PR su `default.json` **e** l'aggiornamento della variabile. Va scritto in `docs/rilascio.md`.
- Le intestazioni del sito non toccano l'app: vanno online con il deploy del server (due deploy, fase 1 e fase 2), indipendenti dal rilascio dell'app.

## Prova manuale (Niko)
- App: punti 1–3 di «Prova dell'app con la capability ristretta».
- Sito: «Verifica della CSP», in locale per ogni task e online dopo ogni deploy.

## Domande aperte
- Nessuna. Se la fase 1 mostra violazioni legittime (es. `style-src` o `font-src` con `data:`), le direttive si aggiornano in questa spec prima della fase 2.
