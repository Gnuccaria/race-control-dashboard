# Piano: adozione del workflow agentico

Riferimento: `docs/workflow-agentico.md`. Branch di lavoro: `claude/ecstatic-albattani-s3jokp`.
Regola del piano: ogni fase si chiude con i controlli verdi (dalla Fase 2 basta `npm run check`) e un commit; dopo ogni fase app, sito e server funzionano come prima.

## Fase 0 · Protezioni minime
- [ ] `.gitignore`: aggiungere `.dev.vars` (anche in `server/`)
- [ ] `.claude/settings.json` con i soli permessi (gli hook arrivano alla Fase 7):
  - [ ] vietata la lettura di `.env.production`, `.dev.vars` (radice e `server/`) e `*.key`
  - [ ] conferma sempre richiesta per `git push`, `npm run deploy`, `wrangler deploy`, `wrangler d1 … --remote`, `wrangler secret …`, `git tag`
- [ ] Verifica: provare che la lettura di `.env.production` venga rifiutata; lint, typecheck e test come oggi (radice e `server`)
- [ ] Commit

## Fase 1 · Pulizia (nessun cambio di comportamento)
- [ ] Mostrare a Niko, **prima di cancellare**:
  - [ ] il contenuto della cartella locale `cap/` (attesi solo `node_modules` della prova CAP, ignorati da git)
  - [ ] la prova che `scripts/prepareLocalServer.mjs`, `scripts/ensureSiteBuild.mjs` e `scripts/startOnlineApp.mjs` sono orfani (nessun riferimento in `package.json`, `server/package.json`, `src-tauri/tauri.conf.json`, workflow e codice)
- [ ] Dopo l'ok: cancellare `cap/` e gli script orfani, togliere `cap/gen` da `eslint.config.js` e `.gitignore`
- [ ] I branch remoti `claude/demo-ruoli-locale` e `claude/poc-cap-odata` li cancella Niko a mano
- [ ] Verifica: lint, typecheck e test come oggi
- [ ] Commit

## Fase 2 · Comandi unici
- [ ] `package.json` (radice):
  - [ ] `test:all` = test di app e sito (`vitest run`) + test del server (`npm run test:run --prefix server`)
  - [ ] `typecheck:all` = `tsc -b --noEmit` + `npm run typecheck --prefix server`
  - [ ] `check` = `lint` + `typecheck:all` + `test:all`, con output conciso (reporter `dot` di Vitest)
- [ ] I test di `shared/` girano una volta sola (proposta: solo dal server, togliendoli dalla configurazione della radice)
- [ ] Verifica: `npm run check` verde, in pochi minuti, con errori leggibili
- [ ] Commit

## Fase 3 · Avvio in locale con D1 locale
Oggi `npm run desktop:dev` usa `.env.production`, cioè server e database **online**.
- [ ] `server/wrangler.local.jsonc` (solo sviluppo): D1 locale, R2 simulato in locale, **senza** il binding Workers AI e **senza** il secondo binding R2 `race_control_protest_videos` con `remote: true` (oggi in `wrangler.jsonc`: in sviluppo si collegherebbe al bucket vero; nel codice non è usato, valutare se toglierlo anche da `wrangler.jsonc`)
- [ ] Script `server:dev` (dalla radice): migrazioni locali + `wrangler dev` su `127.0.0.1:8787`
- [ ] Script `desktop:dev:local` (app sul server locale); l'avvio sul server online resta con un nome esplicito, `desktop:dev:online`; `desktop:dev` da solo non punta più alla produzione
- [ ] Capability Tauri per `http://127.0.0.1:8787/*` solo nella configurazione di sviluppo, non nell'installer
- [ ] `server/.dev.vars.example` con i nomi delle variabili segrete e cosa succede senza (vedi tabella sotto)
- [ ] Script di dati di esempio `server/scripts/seedLocal.ts`: campionato, equipaggi, vetture, tracciati, gare con classifica, qualifiche e cambi pilota, scritti nel D1 locale (`wrangler d1 execute --local`), senza passare dall'accesso Discord; rifiuta di partire se il database indicato non è quello locale
- [ ] Sezione «Ambiente locale» in `CLAUDE.md` (Fase 4) con avvio, dati di esempio e note Windows (punto 23)
- [ ] Verifica: server, sito e app partono in locale con i dati di esempio; `npm run check` verde
- [ ] Commit

### Servizi che restano online anche in sviluppo, e alternative

| Servizio | In sviluppo locale oggi | Alternativa proposta |
| --- | --- | --- |
| Accesso Discord (app e sito) | Vero: OAuth su discord.com con le applicazioni vere (i reindirizzamenti locali `127.0.0.1:47823` e `localhost:5174` sono già registrati) | **A.** Server Discord di prova (guild separata, solo account di test), con le stesse applicazioni. **B.** Discord finto in locale: piccolo server Node che risponde a `/oauth2/authorize`, `/oauth2/token`, `/oauth2/@me`, `/users/@me`, `/guilds/…/members/…`, con l'indirizzo dell'API configurabile solo in sviluppo. Va deciso: B non è un accesso senza Discord (il codice di verifica resta quello vero) ma tocca la stessa area che hai voluto tenere solo sul branch di prova |
| Bot dei ruoli (`DISCORD_BOT_TOKEN`) | Vero se il token è in `.dev.vars`: legge la guild vera (sola lettura) | Senza token: i ruoli si leggono con il token dell'utente; gli equipaggi si riconoscono solo dal ruolo collegato nella scheda (non dal nome). Con il server Discord di prova (A) si usa un bot di prova |
| Messaggi del bot nei canali (risultato dei ticket) | **Scrive nei canali veri** degli equipaggi se il token del bot è in `.dev.vars` | Non mettere il token del bot vero in `.dev.vars`: senza token il messaggio non parte e l'app lo dice. Con A, bot di prova |
| Workers AI (traduzione delle penalità) | Sempre remoto con `wrangler dev` (serve l'accesso a Cloudflare, consuma quota) | Nessun binding in `wrangler.local.jsonc`: le traduzioni restano vuote, come già previsto dal codice; facoltativo un traduttore finto che antepone «[EN]» |
| R2 (video delle proteste) | Simulato in locale da wrangler, tranne il binding `remote: true` | Togliere il binding remoto dalla configurazione locale |
| Siti di vetture e tracciati (gran-turismo.com, wiki fandom, gt-engine) | Veri, solo lettura | Restano veri; facoltativo: modalità che legge le fixture di `server/test/fixtures/` per lavorare offline |
| Mappe dei tracciati e YouTube | Immagini e video caricati dal browser | Nessuna alternativa necessaria |

## Fase 4 · CLAUDE.md e docs/
- [ ] `CLAUDE.md` (< 200 righe), con dentro:
  - [ ] punti 1–8 in forma breve; 11, 13, 14, 15, 18–22, 26
  - [ ] una riga di riassunto per 9 (architettura) e 10 (accesso), con rimando a `docs/architettura.md`
  - [ ] sezione «Ambiente locale» con il punto 23 e i comandi della Fase 3
  - [ ] la guida citata a parole («il workflow da seguire è in docs/workflow-agentico.md»), senza import `@`
- [ ] `docs/architettura.md`: dettaglio di 9 e 10, con gli ID delle applicazioni Discord
- [ ] `docs/decisioni/`: una nota per decisione già presa (regole in `shared/`; Cloudflare Workers + D1; due applicazioni Discord e controllo dell'applicazione del token; PKCE + portachiavi nell'app; ora italiana; fonti esterne con anteprima; aggiornamento automatico firmato)
- [ ] `docs/specs/_template.md` (template della guida)
- [ ] `docs/plans/backlog.md`: punti 25 (avanzi da pulire) e 27 (cose in attesa), più il Worker di prova su Cloudflare
- [ ] Il README resta il manuale per gli utenti; la parte tecnica rimanda a `CLAUDE.md` e `docs/`
- [ ] Verifica: `npm run check` verde (nessun codice toccato)
- [ ] Commit

## Fase 5 · Rete di test di caratterizzazione
Fotografano il comportamento attuale prima di toccare le parti critiche. Nessuna modifica al codice di produzione, salvo il test instabile.
- [ ] Rendere stabile il test «mostra l'errore del server vicino al pulsante» (`src/features/race-results/RaceResults.test.tsx`, punto 24): capire la causa, non aumentare il timeout a caso
- [ ] Permessi degli endpoint: la tabella «endpoint → ruolo richiesto» verificata con un token per ruolo
- [ ] Rotte del Worker: ogni prefisso servito dal Worker è in `run_worker_first` di `wrangler.jsonc`
- [ ] Accesso al sito (`site/src/auth/siteAuthStore.ts`): sessione salvata, rinnovo, uscita forzata su `invalid-grant`
- [ ] Endpoint pubblici delle gare (`/public/races`, `/public/races/:id`): forma della risposta e penalità totali
- [ ] Lato Rust (`src-tauri`): lettura del ritorno OAuth (`state`, codice, errore) con `cargo test`
- [ ] Verifica: `npm run check` verde; i test nuovi falliscono se si introduce volutamente un errore (prova a mano)
- [ ] Commit

## Fase 6 · CI su GitHub Actions
- [ ] Workflow `ci.yml` su push e pull request: `npm ci` (radice e `server`), `npm run check`, build del sito, `cargo test` (Linux)
- [ ] Azioni indicate con l'hash del commit, permessi minimi (`contents: read`)
- [ ] Il rilascio (`desktop-release.yml`) parte solo se la CI dello stesso commit è verde
- [ ] Verifica: la CI gira verde sul branch
- [ ] Commit

## Fase 7 · Hook di Claude Code
- [ ] Hook `PreToolUse`: blocca le modifiche a `.env*`, `.dev.vars`, `*.key` e alle migrazioni già esistenti in `server/migrations/` (si aggiungono solo file nuovi)
- [ ] Hook `PostToolUse` su file `.ts/.tsx` modificati: `eslint` sul solo file, con l'esito restituito all'agente
- [ ] Hook di fine lavoro: `npm run typecheck:all` (veloce); i test completi restano alla CI e a `npm run check`
- [ ] Permessi senza conferma per i comandi sicuri: `npm run lint|typecheck|typecheck:all|test:run|test:all|check`, `npx vitest run`, `git status|diff|log`
- [ ] Verifica: una modifica a `.env.production` viene bloccata; `npm run check` verde
- [ ] Commit

## Fase 8 · Skill e subagent
- [ ] Skill `/task` (dalla guida, `disable-model-invocation: true`)
- [ ] Skill `/nuovo-endpoint` con il dettaglio del punto 5: rotta in `app.ts`, `withAccess` con il ruolo o `authorizeSiteMember`, prefisso in `run_worker_first`, limite del corpo, codice d'errore in `ERROR_KIND_BY_SERVER_CODE` + `messages.serverErrors` in 4 lingue, test dell'API
- [ ] Skill `/migrazione`: file numerato successivo, test, promemoria `db:migrate:remote` prima del deploy
- [ ] Skill `/rilascio` (`disable-model-invocation: true`) con i punti 16 e 17: versione, tag, segreti di GitHub, migrazioni online e deploy
- [ ] Subagent `revisore` (sola lettura, checklist della Fase 4 della guida), `tester`, `esploratore`
- [ ] Verifica: provare `/task` su un task finto; `npm run check` verde
- [ ] Commit

## Fase 9 · Prima funzionalità con il metodo completo
- [ ] Scegliere una funzionalità piccola dal backlog (es. una parte del briefing pre-gara)
- [ ] Spec con intervista in `docs/specs/`, piano in `docs/plans/`, task con TDD, revisione con il subagent, commit per task
- [ ] Retrospettiva di 5 minuti e aggiornamento di `CLAUDE.md`

## Decisioni aperte
- [ ] Fase 3, accesso Discord in sviluppo: server Discord di prova (A) o Discord finto in locale (B)
