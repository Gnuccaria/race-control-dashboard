# Race Control Dashboard
Strumenti per le gare endurance a lobby di una lega Gran Turismo: app desktop per Organizzazione, Direzione Gara e Commissari Sportivi, e sito pubblico dei risultati dove i piloti mandano ticket e proteste.

Il workflow da seguire (spec, piano, task piccoli, verifica, PR) è descritto in docs/workflow-agentico.md; il piano di adozione in corso è in docs/plans/setup-workflow.md.

## Stack e componenti
- App desktop: Tauri 2 + React 19 (React Compiler, Vite 8), in `src/` e `src-tauri/`.
- Sito pubblico: React in `site/`, servito dallo stesso Worker Cloudflare del server.
- Server: Cloudflare Worker in `server/`; dati su D1 (SQLite), video delle proteste su R2 (cancellati dopo 30 giorni), traduzioni delle penalità con Workers AI.
- Accesso: due applicazioni Discord (app e sito), PKCE senza client secret; il server accetta solo i token della propria applicazione e legge i ruoli con un bot.
- Dettaglio di componenti, accesso e ID delle applicazioni: docs/architettura.md. Decisioni già prese: docs/decisioni/.

## Comandi
- Installare: lo fa da solo l'hook SessionStart a inizio sessione, se servono. A mano sempre `npm ci --ignore-scripts --no-audit --no-fund` e `npm ci --ignore-scripts --prefix server --no-audit --no-fund`, come nella CI: mai `npm ci` senza `--ignore-scripts`, mai `npm install`.
- Tutti i controlli (lint, typecheck, test di tutto): `npm run check`
- Solo i test: `npm run test:all`. Solo i tipi: `npm run typecheck:all`. Solo il lint: `npm run lint`
- Un file di test dell'app o del sito: `npx vitest run <percorso>`
- Un file di test del server o di `shared/`: `cd server && npx vitest run <percorso>`
- Mai `npm test` (resta in watch). `npm run test:run` dalla radice non esegue i test di `shared/`: per tutto usare `test:all` o `check`.
- Build dell'app: richiede `.env.production` con `VITE_CREW_API_URL`; senza, `vite.config.ts` si ferma apposta.
- CI (`.github/workflows/ci.yml`, a ogni push e PR verso `main`): `npm run check`, build del sito e, se cambia `src-tauri/`, `cargo test` su Linux. Il controllo obbligatorio per il merge è «CI completata». Il rilascio parte solo con la CI verde, e la firma dell'installer solo con l'approvazione di Niko (docs/rilascio.md).
- Ricerca nel codice: lo strumento di ricerca o `rg`, mai `grep -r` (leggerebbe `.env.production` e `server/.dev.vars`, che `rg` salta perché esclusi da git).

## Ambiente locale
- `npm run server:dev`: migrazioni sul D1 locale e `wrangler dev` su `http://127.0.0.1:8787` (configurazione `server/wrangler.local.jsonc`, senza Workers AI né R2 remoto).
- `npm run seed:local`: dati di esempio nel D1 locale (campionato, 6 equipaggi, gare concluse e in programma, un ticket). Rifiuta `--remote`, `--env`, `--config`, `--preview`.
- `npm run desktop:dev:local`: app sul server locale, etichetta «SERVER LOCALE». Legge da `server/.dev.vars` solo le chiavi degli ID di prova; se mancano si ferma.
- `npm run desktop:dev:online`: app sul server **online, dati veri**, etichetta rossa «PRODUZIONE · dati reali». `npm run desktop:dev` da solo ricorda i due comandi ed esce.
- `npm run site:dev:local`: sito su `localhost:5174` con proxy verso il server locale (`LOCAL_SERVER_URL` per cambiarlo).
- Discord in locale: applicazioni vere, bot e server Discord di prova; il token del bot di prova sta in `server/.dev.vars`, che non si legge mai. Modello delle chiavi: `server/.dev.vars.example`.
- Nel container cloud la parte Rust non compila (mancano GTK/WebKit): le prove di Tauri le fa Niko sul suo PC.
- PC Windows di Niko: cargo fallisce con `CRYPT_E_NO_REVOCATION_CHECK` se manca `check-revoke = false` in `%USERPROFILE%\.cargo\config.toml`; meglio tenere il progetto fuori da OneDrive.

## Struttura
- `src/features/<nome>/{components,hooks,model,services}`: una cartella per funzionalità dell'app.
- `src/components`, `src/hooks`: parti generiche dell'app (`ServerQueryStatus`, `useSelectionDelete`, `SourceRefreshPanel`, `CatalogTable`, `MissingValue`). Cercale prima di scriverne di nuove.
- `src/i18n/messages/`: testi in 4 lingue. `src/services/serverApi.ts`: chiamate al server e codici d'errore.
- `shared/`: regole comuni ad app e server (convalide, calcoli); controlli di base in `shared/valueRules.ts` (`fieldsOf`, `isPositiveInteger`, `normalizeSpaces`).
- `server/src/app.ts`: rotte; `server/src/auth/`: accesso e ruoli; `server/migrations/`: schema del database; `server/test/`: test dell'API (SQLite in memoria con `node:sqlite`, Discord simulato).
- `site/src/`: sito pubblico. `src-tauri/`: parte Rust (ritorno OAuth, portachiavi).
- `scripts/`: avvio in locale (server, app, sito). `docs/`: architettura, decisioni, spec, piani.

## Convenzioni
- Rispondere sempre in italiano. Commenti in italiano; nomi di variabili, funzioni e costanti in inglese e parlanti.
- Ogni testo visibile va in italiano, inglese, francese e tedesco in `src/i18n/messages/` (`it.ts` definisce il tipo `Messages`). In francese spazio fine insecabile prima di `? ! : ;`.
  - Eccezione: le etichette di sviluppo (`src/app/ServerModeBadge/`) tengono i testi nel componente, che si carica solo con `import.meta.env.DEV`, così non finiscono nell'installer.
- Ogni regola (convalida, calcolo) sta in `shared/` e il server la ricontrolla sempre: l'app può essere manomessa, il server no.
- La penalità dei cambi pilota la calcola sempre il server (coefficiente 2,5, margine 2 s); quella mandata dall'app non conta.
- Date e orari di gare, qualifiche e proteste sono in ora italiana (`shared/raceSchedule.ts`). La sessione di una protesta (qualifiche o gara) si deduce dall'orario di invio.
- L'equipaggio di chi scrive dal sito si riconosce solo dall'ID del ruolo Discord collegato nella scheda dell'equipaggio (unico per equipaggio); senza ruolo collegato non può mandare ticket né proteste.
- Schema del database: sempre una migrazione nuova, con la skill `/migrazione`. Le migrazioni esistenti non si modificano mai (quelle già su `main` le blocca un hook).
- Endpoint nuovo o modificato: segui la skill `/nuovo-endpoint` (accesso, `run_worker_first`, limite del corpo, errori in 4 lingue, catalogo delle rotte, test).
- Il README è il manuale per gli utenti: va aggiornato a ogni funzionalità visibile.

## Trappole note
- Un server nuovo chiamato dall'app va aggiunto alla capability HTTP di Tauri (`src-tauri/capabilities/default.json`).
- Per i server locali `127.0.0.1`, mai `localhost`: su Windows `localhost` può risolvere in IPv6.
- `desktop:dev:online` lavora sui dati veri: per sviluppare usare `desktop:dev:local`.

## Regole di lavoro
- Prima di modificare codice leggi i file coinvolti; per i task non banali proponi un piano e aspetta conferma.
- Non dichiarare che qualcosa funziona prima che `npm run check` sia verde (e la build, se il cambiamento la tocca).
- Hook del progetto (`.claude/settings.json`, codice e test in `.claude/hooks/`): eslint sul file `.ts/.tsx` dopo ogni modifica, `typecheck:all` a fine lavoro se sono cambiati file TypeScript, blocco di file segreti, push su `main`, tag e release, migrazioni esistenti. Non sostituiscono `npm run check` prima della PR. Gli errori che restituiscono vanno corretti, non aggirati; per i documenti che nominano file protetti o migrazioni usare lo strumento di modifica, non script.
- Non modificare i test esistenti per farli passare: se un test sembra sbagliato, segnalalo.
- Nei test aspetta il dato che serve (l'opzione, il valore caricato), non solo il controllo che lo conterrà: per i menu `src/test/chooseLoadedOption.ts`. Non alzare i timeout.
- Niente dipendenze nuove senza chiedere. Niente modifiche fuori dall'ambito del task: annotale come suggerimenti.
- Lavori decisi ma non pianificati: `docs/plans/backlog.md`. Funzionalità nuove: spec in `docs/specs/` (modello `docs/specs/_template.md`), piano in `docs/plans/`.

## Git
- Lavora solo sul branch `claude/*` della sessione, creato da `main` aggiornato.
- Ogni confronto con `main` (diff, log, merge-base, branch nuovi) usa `origin/main` dopo `git fetch origin main`, es. `git diff origin/main...HEAD`: mai il `main` locale, che nel container può essere vecchio. Su quel branch puoi fare commit e push senza chiedere: l'ambiente cloud è temporaneo e il lavoro non deve andare perso.
- `main` non si tocca mai: si aggiorna solo con una Pull Request, e anche Niko unisce solo tramite PR. Push su `main` e push forzati sono vietati (permessi, hook `.claude/hooks/protect-main-branch.mjs` e protezione «Protezione main» su GitHub).
- Tag e release vietati all'agente (permessi `deny` e hook `.claude/hooks/protect-main-branch.mjs`): niente `git tag`, push di tag, `gh release create|delete|edit|upload` né `gh api` che crea o modifica `git/refs`, `git/tags` o `releases`. Li crea Niko dal suo PC: l'agente prepara versione, PR e controlli, poi indica i comandi. Per leggere i tag: `git ls-remote --tags origin` o `gh api` in lettura.
- Chiedono sempre conferma: `npm run deploy`, `wrangler deploy`, comandi `--remote`, `wrangler secret`.
- Se le regole di permesso non distinguono il branch di un comando, dillo prima di procedere.
- Commit piccoli, uno per task verificato; messaggi in italiano, che dicano il perché.
- A fine lavoro: push sul tuo branch e PR verso main (passi e descrizione standard nella skill `/task`). Mai il merge. Nelle sessioni cloud `gh pr` non funziona: usa `gh api`.
- Rilascio e deploy solo su richiesta esplicita di Niko, con la skill `/rilascio`.

## Skill e subagent (`.claude/skills/`, `.claude/agents/`)
- `/task <piano>`: prossimo task del piano, dai test alla PR (solo su richiesta). `/rilascio`: solo su richiesta.
- `/nuovo-endpoint`, `/migrazione`: checklist, da seguire anche quando non sono chiamate per nome.
- Subagent: `revisore` (diff contro la spec, sola lettura), `tester` (test dai criteri), `esploratore` (domande sul codice, sola lettura).

## Sicurezza e privacy
- Mai leggere, mostrare o modificare `.env*`, `.dev.vars*` e `*.key` (tranne gli `.example`): li bloccano permessi e hook, non cercare altre strade.
- L'email di Niko non va mai in richieste esterne. Nessun segreto nel codice, nei log o nei documenti.
- Le variabili `VITE_*` finiscono nell'app compilata: mai un segreto in una `VITE_*`.
