# Piano: capability HTTP ristretta e intestazioni di sicurezza del sito

Spec: `docs/specs/capability-e-csp.md`. Fase 9 di `docs/plans/setup-workflow.md`, quarta correzione.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «capability HTTP limitata all'indirizzo del server», «intestazioni di sicurezza del sito».

I task 1 (app) e 2–4 (sito) sono indipendenti. Il task 5 si fa solo dopo il deploy della fase 1 e la conferma di Niko.

## Task

- [x] **1 · Capability HTTP limitata all'indirizzo esatto del server, con controllo in build**
  - Obiettivo: criteri 1–5 della spec.
  - File:
    - `src-tauri/capabilities/default.json`: `https://*.workers.dev/*` → `https://race-control-api.race-control-dashboard.workers.dev/*`; `description` aggiornata;
    - `vite.config.ts`: con un server che non è locale, confronto dell'origine di `VITE_CREW_API_URL` con le origini della capability (Discord escluso), con un messaggio d'errore in italiano. La funzione di controllo va accanto a `assertInstallerServerUrl` e legge `default.json`, non una copia dell'indirizzo;
    - `scripts/configGuards.test.mjs`: **solo test nuovi** (URL esatte in `default.json`; build ferma con altro sottodominio, `http://`, porta diversa; build che passa con `/` finale e maiuscole);
    - `docs/architettura.md` (riga «Capability HTTP»), `docs/rilascio.md` (sezione «Cosa deve esserci su GitHub»: la variabile `VITE_CREW_API_URL` deve avere la stessa origine della capability; cambiare server = PR su `default.json` + variabile).
  - Verifica: test nuovi prima rossi, poi verdi con `npx vitest run scripts/configGuards.test.mjs`; `npm run check` verde; nella CI verde anche `cargo test`, che parte perché cambia `src-tauri/`. Prova di Niko: punti 1 e 2 di «Prova dell'app con la capability ristretta» della spec.
  - Dipende da: niente.

- [x] **2 · Script del tema del sito in un file separato**
  - Obiettivo: criterio 9 della spec.
  - File: `site/index.html` (al posto dello script in linea, `<script src="/theme-init.js"></script>` nello stesso punto); nuovo `site/public/theme-init.js` (stesso codice e commento); test che `site/index.html` non abbia `<script>` senza `src` (in `scripts/configGuards.test.mjs` o in un test del sito).
  - Verifica: test prima rosso, poi verde; `npm run check` e `npm run site:build` verdi; `site/dist/theme-init.js` presente. Prova di Niko in `site:dev:local`: scegliere la modalità notte, ricaricare la pagina e controllare che non ci sia un lampo di tema chiaro.
  - Dipende da: niente.

- [x] **3 · Intestazioni di sicurezza sulle risposte del Worker (Report-Only)**
  - Obiettivo: criteri 10–11 della spec, fase 1.
  - File:
    - nuovo `server/src/http/securityHeaders.ts`: nome dell'intestazione CSP in una costante esportata (es. `CSP_HEADER_NAME`, fase 1: `Content-Security-Policy-Report-Only`), CSP delle pagine (criterio 7, esportata per il task 4), CSP delle risposte del Worker per rotta, `nosniff`, `Referrer-Policy`, e una funzione che aggiunge le intestazioni a una `Response` senza toccare quelle che ci sono già (ricreandola se le intestazioni non si possono modificare);
    - `server/src/index.ts` o `server/src/app.ts`: applicazione all'uscita del gestore, in un solo punto;
    - test nuovi in `server/test/`: JSON, errore 404, 304 e PDF del referto, pagina 429 del referto; per il PDF `frame-ancestors 'self'` con `ETag`, `Cache-Control` e `Content-Disposition` invariati; per la 429 anche `Retry-After` invariato. I test leggono il nome dell'intestazione CSP da `CSP_HEADER_NAME`, mai scritto per esteso (criterio 12).
  - Verifica: test prima rossi, poi verdi con `cd server && npx vitest run <file>`; `npm run check` verde; in locale (`npm run server:dev`) i `curl -sI` su `/public/races` e sul referto PDF del punto 2 di «Verifica della CSP».
  - Dipende da: niente.

- [x] **4 · File `_headers` del sito (Report-Only) e controllo di coerenza**
  - Obiettivo: criteri 6–8 e 12 della spec, fase 1.
  - File: nuovo `site/public/_headers` (regola `/*` con le intestazioni del criterio 6 e la CSP del criterio 7, come Report-Only); test nuovo in `server/test/` che legge `../site/public/_headers` e lo confronta con `securityHeaders.ts` (nome dell'intestazione letto da `CSP_HEADER_NAME`, mai scritto per esteso; CSP delle pagine, `nosniff`, `Referrer-Policy`).
  - Verifica: test prima rosso, poi verde; `npm run check` e `npm run site:build` verdi; `site/dist/_headers` presente; in locale (`npm run site:build`, poi `npm run server:dev`) i `curl -sI` su `/`, `/gare/1` e un file di `/assets/…` mostrano le intestazioni. Prova di Niko: «Verifica della CSP → In locale», punti 3–5 (nessun avviso `[Report Only]`).
  - Dopo l'unione (Niko, non l'agente): `npm run deploy` con la sua conferma, poi «Verifica della CSP → Dopo la pubblicazione», fase 1. L'esito del giro dopo almeno un weekend di gara (avvisi trovati su Chrome e Firefox, o nessuno) va scritto nella PR del task 5.
  - Dipende da: task 2 (altrimenti lo script in linea genera avvisi) e task 3 (modulo `securityHeaders.ts`).

- [x] **5 · CSP bloccante**
  - Obiettivo: criterio 14 della spec.
  - Prerequisito (criterio 14, con il cambio del 7/12/2026: prova completa simulata al posto del weekend di gara): sul sito pubblicato in fase 1, dopo almeno un weekend di gara, Niko ha trovato zero avvisi CSP in tutte le pagine dell'elenco di «Verifica della CSP» (punto 3), su Chrome e su Firefox. Se ci sono state violazioni legittime, prima si aggiorna la spec (criterio 7) con Niko.
  - File: solo la costante `CSP_HEADER_NAME` in `server/src/http/securityHeaders.ts` e il nome dell'intestazione in `site/public/_headers` (`Content-Security-Policy`). Nessun test cambia: leggono tutti la costante, e il test di coerenza fallisce se si aggiorna solo uno dei due file.
  - Chiusura: spuntare in `docs/plans/setup-workflow.md`, Fase 9, la casella «Capability HTTP ristretta e intestazioni di sicurezza del sito», nello stesso commit. Aggiungere al `docs/plans/backlog.md` i suggerimenti fuori ambito della spec (altre intestazioni).
  - Verifica: `npm run check` e `npm run site:build` verdi; in locale i `curl -sI` mostrano `Content-Security-Policy`, e il giro del punto 3 di «Verifica della CSP» non mostra righe `(blocked:csp)`. Dopo l'unione Niko pubblica e ripete la prova online.
  - Dipende da: task 4 pubblicato e confermato.

## Dopo il piano (non sono task di `/task`)
- Rilascio dell'app con la capability ristretta, solo su richiesta di Niko con `/rilascio`. Prima, prova da `main` con «Installer desktop» → Run workflow e installer di prova sul PC di Niko (punto 3 di «Prova dell'app con la capability ristretta»). La firma non cambia.
