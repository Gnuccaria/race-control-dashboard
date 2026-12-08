# Backlog

Lavori decisi ma non ancora pianificati. Quando uno parte, diventa una spec in `docs/specs/` e un piano in `docs/plans/`.

## Ambiente e strumenti
- [ ] **Discord finto in locale (opzione B)** per test end-to-end automatici: piccolo server che risponde agli endpoint OAuth e dei membri usati dal codice, con l'indirizzo dell'API di Discord configurabile solo in sviluppo. Il codice di verifica resta quello vero.
- [ ] **Togliere il binding R2 remoto da `server/wrangler.jsonc`** (`race_control_protest_videos`, `remote: true`): nel codice non è usato (i video passano da `PROTEST_VIDEOS`). Prima controllare con `git log` perché è stato aggiunto: risulta già nel primo commit (`8872b07`, 16/11/2026), quindi probabilmente creato dalla dashboard di Cloudflare. Task separato, con verifica che upload e lettura dei video funzionino ancora online.
- [ ] **Dependabot per le azioni di GitHub** (dalla Fase 6): `.github/dependabot.yml` con l'ecosistema `github-actions`, così gli hash delle azioni fissate si aggiornano con una PR invece di invecchiare.
- [x] **Hook di fine lavoro senza dipendenze installate** (dalla Fase 8): fatto in una PR a parte. L'hook SessionStart `.claude/hooks/install-dependencies.mjs` installa con `npm ci --ignore-scripts` (radice e `server/`) solo se serve; `typecheck-on-stop.mjs` senza `node_modules` dice «dipendenze mancanti» invece di mostrare falsi errori di tipo. I due `npm ci --ignore-scripts … --no-audit --no-fund` sono consentiti senza conferma. Test in `install-dependencies.test.mjs`, `typecheck-on-stop.test.mjs`, `settings.test.mjs` e `scripts/configGuards.test.mjs` (istruzioni di CLAUDE.md).
- [ ] **README, riga 156: sostituire `npm install` con le istruzioni di installazione corrette** (`npm ci --ignore-scripts`, radice e, per chi sviluppa il server, `server/`).
- [ ] **Worker di prova su Cloudflare**, con un suo database D1 e un suo bucket R2, per provare online senza toccare i dati veri.
- [ ] **La procedura /agents è stata rimossa da Claude Code**: dove la documentazione (CLAUDE.md, guida, skill) la cita, sostituirla con «chiedi all'agente di elencare i subagent». Oggi la citano `docs/workflow-agentico.md` (paragrafo sui subagent e tabella dei comandi); in `CLAUDE.md` e nelle skill non risulta.
- [ ] **Altre intestazioni di sicurezza del sito** (fuori ambito di `docs/specs/capability-e-csp.md`): valutare `Strict-Transport-Security`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` e `X-Frame-Options` (ridondante con `frame-ancestors` della CSP, utile solo per browser vecchi), da aggiungere a `server/src/http/securityHeaders.ts` e `site/public/_headers` insieme (il controllo di coerenza di `server/test/siteHeaders.test.ts` va esteso alle nuove).

## Test
- [ ] **Test lenti di RaceResults e Championships** (dalla Fase 5): `src/features/race-results/RaceResults.test.tsx` › «propone solo gli equipaggi del campionato, segnala i doppioni e salva» (7–8,5 s senza carico, oltre i 15 s con la CPU satura: 1 volta su 15 giri) e `src/features/championships/Championships.test.tsx` › «nome, durate con lo stint (fino a tre)…» (9,1 s). Accorciarli o dividerli, non alzare il timeout.
- [ ] **Accesso al sito, comportamenti sospetti** (dalla Fase 5, PR 2; fotografati in `site/src/auth/siteAuthStore.test.ts`, segnati «SOSPETTO»):
  - [ ] Rinnovo non disponibile durante l'uso (Discord o server giù per un momento): lo stato diventa «uscito» con l'errore, i token restano e non si riprova fino alla riapertura della pagina (all'apertura invece il profilo si riprova tre volte). Dal task 2 di `protezione-sovraccarico` riguarda anche `too-many-requests`, che nel rinnovo segue la stessa strada (spec `docs/specs/protezione-sovraccarico.md`, criterio 9). Pianificato: spec `docs/specs/rinnovo-accesso-sito.md`, piano `docs/plans/rinnovo-accesso-sito.md`.
  - [ ] Archiviazione del browser non disponibile: si risulta entrati, ma `getFreshSiteAccessToken` restituisce `null`, quindi ticket e proteste non partono. Il commento in `writeStorage` dice che «l'accesso dura finché la pagina è aperta»: vale per lo stato, non per le richieste.
  - [ ] **Errori passeggeri mostrati come «non trovato» o «accedi»** (dalla revisione del task 2 di `protezione-sovraccarico`): le pagine di dettaglio di protesta e ticket (`ProtestDetailPage.tsx`, `DisconnectionTicketDetailPage.tsx`) mostrano «non trovato» per ogni problema diverso da `signed-out`, anche `too-many-requests` e `unavailable`; il video della protesta (`fetchProtestVideoBlob`) e il suo caricamento (`uploadProtestVideo`) mostrano «non disponibile» senza il testo «troppe richieste»; le pagine Ticket e Protesta da uscito mostrano il testo dell'errore solo per `invalid-grant`, quindi dopo un rinnovo con `too-many-requests` o `discord-unavailable` compare l'invito ad accedere invece di «riprova tra poco».
  - Minori, da sapere: `invalid-request` sul profilo viene riprovato tre volte; token salvati illeggibili restano in `localStorage` (si risulta usciti).
- [ ] **Commento sbagliato in `server/test/siteAuthApi.test.ts`** (riga 89 circa, test con il Discord «occupato»): dice che la prima lettura del profilo riceve «429 e poi 503», ma il Discord finto risponde solo 429 e poi passa al Discord simulato normale. Correggere solo il commento (autorizzato da Niko), senza toccare asserzioni né Discord finto.
- [ ] **Test del controllo «si apre solo l'indirizzo di Discord»** (dalla Fase 5, PR 3): oggi il controllo del prefisso `https://discord.com/oauth2/authorize?` sta dentro il comando Tauri `authorize_in_browser`, che richiede una finestra, e non si prova senza rifattorizzare. Spostarlo in una funzione a sé e provarla con `cargo test`.

## Accesso e ruoli
- [ ] **README, per gli amministratori: la revoca di un ruolo non è immediata.** Il server ricorda per 5 minuti l'esito del controllo dei ruoli Discord, quindi chi perde il ruolo può usare la sua parte dell'app ancora per qualche minuto. Da sapere, non da correggere: spiegarlo nella sezione «Accesso e ruoli» del README.

## Domande per la lega
- [ ] **Chi decide penalità e reprimende?** Oggi solo il ruolo Organizzazione. Chiedere alla lega se devono poterle decidere anche Direzione Gara o Commissari Sportivi; se sì, diventa un task con la modifica dei ruoli nel server e nell'app.

## Avanzi da pulire (punto 25)
- [x] Script non usati in `scripts/` (`prepareLocalServer.mjs`, `ensureSiteBuild.mjs`, `startOnlineApp.mjs`): riusati nella Fase 3a (`server:dev`, `seed:local`, `desktop:dev:online`), nessuno da cancellare.

## In attesa (punto 27)
- [ ] **Pubblicazione del sito**: dominio personalizzato e pubblicazione automatica a ogni merge su `main`.
- [ ] **Briefing pre-gara**: domande aperte su lingua, litri o percentuale, durata delle qualifiche (anche con lo shootout), tabella del meteo, dati per tracciato.
- [ ] Correzioni di sicurezza in sospeso: vedi gli advisory privati su GitHub
- [ ] **Firma del rilascio: rinominare il ramo `firma-prova` di `scripts/release/signRelease.mjs` in «chiave di test».** Dopo la prova B l'environment `firma-prova` non esiste più e `checkReleaseRef.mjs` non lo sceglie più: in `signRelease.mjs` (`choosePublicKey`, `SIGNING_ENVIRONMENTS.test`) quel ramo serve solo ai test, che controllano la firma con una chiave generata dentro il test. Da fare in una PR separata, con i test di `signRelease.test.mjs`, i commenti di `desktop-release.yml` sulla variabile `TAURI_SIGNING_PUBLIC_KEY` e la frase di `docs/rilascio.md` («Prova senza pubblicare») su come riattivare una prova da un branch, che oggi conta su quel ramo.
