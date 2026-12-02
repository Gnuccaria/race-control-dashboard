# Piano: adozione del workflow agentico

Riferimento: `docs/workflow-agentico.md`. Branch di lavoro: `claude/ecstatic-albattani-s3jokp`.
Regola del piano: ogni fase si chiude con i controlli verdi (dalla Fase 1 basta `npm run check`) e un commit; dopo ogni fase app, sito e server funzionano come prima. Le fasi segnate «decisione» aspettano una scelta di Niko prima di partire.

## Fase 0 · Pulizia (nessun cambio di comportamento)
- [ ] Cancellare su GitHub i branch `claude/demo-ruoli-locale` e `claude/poc-cap-odata` (da fare a mano: la sessione non può cancellare branch remoti)
- [ ] Cancellare la cartella locale `cap/` rimasta dalla prova CAP (solo `node_modules`, ignorata da git) e togliere `cap/gen` dagli ignore di eslint e `.gitignore`
- [ ] Togliere gli script orfani `scripts/prepareLocalServer.mjs`, `scripts/ensureSiteBuild.mjs`, `scripts/startOnlineApp.mjs` (nessun `package.json` li richiama più)
- [ ] Verifica: `npm run lint`, `npm run typecheck`, `npx vitest run`, poi `npm run typecheck` e `npx vitest run` in `server`
- [ ] Commit

## Fase 1 · Comandi unici
- [ ] `server/package.json`: aggiungere `lint` (nessuno: il lint parte dalla radice) e verificare che `test:run` e `typecheck` siano gli unici comandi necessari
- [ ] `package.json` (radice): aggiungere
  - [ ] `test:all` = test dell'app e del sito (`vitest run`) + test del server (`npm run test:run --prefix server`)
  - [ ] `typecheck:all` = `tsc -b --noEmit` + `npm run typecheck --prefix server`
  - [ ] `check` = `lint` + `typecheck:all` + `test:all` (con output conciso: reporter `dot` di Vitest)
- [ ] Documentare che `npm test` è in modalità watch e che un agente deve usare `test:run` / `test:all`
- [ ] Decidere se i test di `shared/` devono girare due volte (oggi li include sia la radice sia `server/vitest.config.ts`); proposta: solo nel server
- [ ] Rendere stabile il test «mostra l'errore del server vicino al pulsante» (`src/features/race-results/RaceResults.test.tsx`), che a volte fallisce sotto carico: capire la causa, non aumentare il timeout a caso
- [ ] Verifica: `npm run check` verde, in pochi minuti, con errori leggibili
- [ ] Commit

## Fase 2 · Avvio in locale senza produzione (decisione)
Oggi `npm run desktop:dev` usa `.env.production`, quindi il server e il database **online**: un agente che prova l'app scrive sui dati veri.
- [ ] Decisione: (a) server locale con `wrangler dev --local` e D1 locale per lo sviluppo, oppure (b) un Worker di prova separato su Cloudflare con un suo database
- [ ] Script `server:dev` (wrangler in locale su `127.0.0.1:8787`, migrazioni locali applicate prima) e `desktop:dev:local` che punta lì; `desktop:dev` online resta disponibile solo con un nome esplicito (es. `desktop:dev:online`)
- [ ] `server/.dev.vars.example` con le variabili non segrete e i nomi di quelle segrete (bot), da copiare in `.dev.vars` (già da ignorare in git)
- [ ] Capability Tauri: aggiungere `http://127.0.0.1:8787/*` solo per la build di sviluppo (configurazione separata), non nell'installer
- [ ] Verifica: app e sito partono in locale; `npm run check` verde
- [ ] Commit

## Fase 3 · CLAUDE.md e docs/
- [ ] `CLAUDE.md` (< 200 righe) dal modello della guida: progetto, stack, comandi della Fase 1–2, struttura delle cartelle, convenzioni approvate, regole di lavoro, «da non fare»
- [ ] `.claude/rules/` per il materiale lungo che serve solo a volte: testi in 4 lingue, nuovi endpoint, migrazioni, rilascio
- [ ] `docs/architettura.md`: app Tauri, sito, Worker + D1 + R2 + Workers AI, Discord (due applicazioni + bot), fonti esterne di vetture e tracciati, flusso dei dati
- [ ] `docs/decisioni/` con una nota per decisione già presa: regole in `shared/`; Cloudflare Workers + D1; due applicazioni Discord e controllo dell'applicazione del token; PKCE + portachiavi nell'app; ora italiana per gare e proteste; fonti esterne con anteprima prima del salvataggio; aggiornamento automatico firmato
- [ ] `docs/specs/_template.md` (template della guida) e cartella `docs/plans/`
- [ ] README: resta il manuale per gli utenti; la parte tecnica (installazione, controlli) rimanda a CLAUDE.md e `docs/`
- [ ] Verifica: `npm run check` verde (nessun codice toccato)
- [ ] Commit

## Fase 4 · Rete di test di caratterizzazione
Fotografano il comportamento attuale prima di toccare le parti critiche. Nessuna modifica al codice di produzione.
- [ ] Permessi degli endpoint: una tabella «endpoint → ruolo richiesto» verificata con un token per ruolo (oggi il controllo c'è endpoint per endpoint, ma nessun test copre la matrice intera)
- [ ] Rotte del Worker: ogni prefisso servito dal Worker (`/crews`, `/races`, `/public/…`) è in `run_worker_first` di `wrangler.jsonc`; un endpoint nuovo dimenticato lì finirebbe nella pagina del sito
- [ ] Accesso al sito (`site/src/auth/siteAuthStore.ts`): sessione salvata, rinnovo, uscita forzata su `invalid-grant` (oggi senza test)
- [ ] Endpoint pubblici delle gare (`/public/races`, `/public/races/:id`): forma della risposta e penalità totali
- [ ] Lato Rust (`src-tauri`): lettura del ritorno OAuth (`state`, codice, errore) con `cargo test`
- [ ] Verifica: `npm run check` verde; i test nuovi falliscono se si introduce volutamente un errore (prova a mano)
- [ ] Commit

## Fase 5 · CI su GitHub Actions
- [ ] Workflow `ci.yml` su push e pull request: `npm ci` (radice e `server`), `npm run check`, build del sito, `cargo test` sul lato Rust (Linux)
- [ ] Azioni indicate con l'hash del commit, permessi minimi (`contents: read`)
- [ ] Il rilascio (`desktop-release.yml`) parte solo se la CI dello stesso commit è verde (collegato al punto 3 di sicurezza, oggi in attesa)
- [ ] Verifica: la CI gira verde sul branch
- [ ] Commit

## Fase 6 · Permessi e hook di Claude Code
- [ ] `.claude/settings.json` con permessi:
  - consentiti senza conferma: `npm run lint|typecheck|typecheck:all|test:run|test:all|check`, `npx vitest run`, lettura file, `git status|diff|log`
  - sempre con conferma: `git push`, `npm run deploy`, `wrangler deploy`, `wrangler d1 … --remote`, `wrangler secret`, `git tag`, cancellazioni
  - negati: lettura e modifica di `.env.production`, `.dev.vars`, `*.key`
- [ ] Hook `PreToolUse`: blocca le modifiche a `.env*`, `.dev.vars`, `*.key` e alle migrazioni già esistenti in `server/migrations/` (si aggiungono solo file nuovi)
- [ ] Hook `PostToolUse` su file `.ts/.tsx` modificati: `eslint` sul solo file, con l'esito restituito all'agente
- [ ] Hook di fine lavoro: `npm run typecheck:all` (veloce); i test completi restano alla CI e a `npm run check`
- [ ] Verifica: provare che una modifica a `.env.production` venga bloccata; `npm run check` verde
- [ ] Commit

## Fase 7 · Skill e subagent
- [ ] Skill `/task` (dalla guida, con `disable-model-invocation: true`)
- [ ] Skill `/nuovo-endpoint`: rotta in `app.ts`, `withAccess` con il ruolo, prefisso in `run_worker_first`, limite del corpo, codice d'errore nuovo in `ERROR_KIND_BY_SERVER_CODE` + `messages.serverErrors` in 4 lingue, test dell'API
- [ ] Skill `/migrazione`: file numerato successivo, test, promemoria `db:migrate:remote` prima del deploy
- [ ] Skill `/rilascio` (`disable-model-invocation: true`): versione in `package.json` e `package-lock.json`, tag `vX.Y.Z` uguale alla versione, controlli prima del tag
- [ ] Subagent `revisore` (sola lettura, checklist della Fase 4 della guida), `tester`, `esploratore`
- [ ] Verifica: provare `/task` su un task finto; `npm run check` verde
- [ ] Commit

## Fase 8 · Prima funzionalità con il metodo completo
- [ ] Scegliere una funzionalità piccola tra quelle in attesa (es. una parte del briefing pre-gara)
- [ ] Spec con intervista in `docs/specs/`, piano in `docs/plans/`, task con TDD, revisione con il subagent, commit per task
- [ ] Retrospettiva di 5 minuti e aggiornamento di CLAUDE.md
