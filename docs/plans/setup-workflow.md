# Piano: adozione del workflow agentico

Riferimento: `docs/workflow-agentico.md`. Lavori non pianificati: `docs/plans/backlog.md`. Dalla Fase 4 le regole valide sempre sono in `CLAUDE.md` e `docs/`.
Regola del piano: ogni fase si chiude con i controlli verdi (dalla Fase 2 basta `npm run check`) e un commit; dopo ogni fase app, sito e server funzionano come prima.
Niko usa Claude Code solo dal browser (sessioni cloud), mai in locale: hook e impostazioni di `.claude/` devono funzionare nel container cloud (Linux). L'app e il sito in locale li avvia Niko sul suo PC.

## Come lavoriamo con git
- Ogni sessione lavora sul proprio branch `claude/*`, creato da `main` aggiornato, e porta il lavoro su `main` tramite una Pull Request. Sul proprio branch l'agente può fare push senza chiedere: l'ambiente cloud è temporaneo e il lavoro non deve andare perso.
- `main` non si tocca mai: si aggiorna solo con una Pull Request, e anche Niko unisce solo tramite PR. Push su `main` e push forzati sono **vietati** nei permessi, non solo da confermare. I tag chiedono sempre conferma.
- Protezione su GitHub (attivata da Niko, verificata dall'agente con l'API): ruleset «Protezione main» sul branch predefinito, attivo, senza eccezioni; vieta cancellazione e push forzati e richiede una Pull Request (0 approvazioni).
- Se le regole di permesso non riescono a distinguere i branch, l'agente lo dice prima di procedere e si decide insieme.
- Dalla Fase 9: un branch per funzionalità, creato da `main` aggiornato.

## Fase 0 · Protezioni minime
- [x] `.gitignore`: aggiunti `.dev.vars` e `.dev.vars.*` (tranne `.dev.vars.example`), validi anche per `server/.dev.vars`
- [x] `.claude/settings.json`, permessi:
  - [x] vietate lettura e modifica di `.env.production`, `.dev.vars` (radice e `server/`) e `*.key`
  - [x] vietati i push espliciti su `main` (`… main`, `…:main`, `refs/heads/main`) e i push forzati (`--force`, `-f`, `+refspec`, `--mirror`)
  - [x] push sul branch `claude/*` consentito senza conferma (`git push origin claude/…`, `git push -u origin claude/…`)
  - [x] conferma richiesta per `git tag` e push di tag, `npm run deploy`, `wrangler deploy`, `wrangler d1 … --remote` (e `npm run db:migrate:remote`), `wrangler secret …`
- [x] Hook `PreToolUse` anticipato qui (`.claude/hooks/protect-secrets.mjs`): da terminale le regole non fermavano i nomi con caratteri jolly (`cat .env.prod*`); l'hook blocca lettura e modifica di `.env*`, `.dev.vars*` e `*.key` (tranne gli `.example`) anche così, con qualunque strumento
- [x] Verifiche (esito nel messaggio di chiusura della fase):
  - [x] strumento di lettura dei file: rifiutato su tutti e tre i file
  - [x] terminale: rifiutati `cat`, `head`, `grep` e `rm` con il nome intero; con i caratteri jolly rifiutati solo dopo l'hook
  - [x] git (con `--dry-run`): rifiutati `origin main`, `HEAD:main`, `--force`, `+refspec`; consentito il push sul branch `claude/*`
  - [x] lint, typecheck e test come oggi (radice e `server`)
- [x] Protezione di `main` su GitHub (ruleset «Protezione main»): attivata da Niko, verificata con l'API
- [x] Hook `PreToolUse` sui push (`.claude/hooks/protect-main-branch.mjs`), secondo livello dopo GitHub: calcola il branch di destinazione dal comando, oppure dal branch corrente e dal suo upstream, e blocca se è `main` (anche `HEAD`, `x:main`, `--delete main`, `--all`, `--mirror`, `cd …` e `git -C …`)
- [x] Verifiche del controllo dei push (con `--dry-run`, su un repository finto nella cartella temporanea, per non toccare `main`):
  - [x] `git push` senza branch stando su `main`: bloccato
  - [x] `git push origin HEAD` da `main`: bloccato
  - [x] push dal branch `claude/*` (senza branch e con `origin claude/…`): consentito
- [x] **Limite noto dell'hook dei file segreti**: blocca anche i comandi che nominano quei file solo come testo (es. un commit o uno script che li cita); per i documenti si usa lo strumento di modifica, che controlla solo il percorso. Per ora va bene così; se nelle prossime fasi blocca spesso, l'agente lo segnala e lo si affina (affinato poi, in anticipo sulla Fase 7: vedi lì)
- [x] Commit e push

## Fase 1 · Pulizia (nessun cambio di comportamento)
- [x] Script in `scripts/` (`prepareLocalServer.mjs`, `ensureSiteBuild.mjs`, `startOnlineApp.mjs`): verificato che non sono usati da nessuna parte (nessun riferimento in `package.json`, `server/package.json`, `src-tauri/tauri.conf.json`, workflow, configurazioni di Vite, codice e README, né in alcun commit dal primo); l'unico riferimento è l'import di `ensureSiteBuild.mjs` dentro `prepareLocalServer.mjs`. Non cancellati: la decisione passa alla Fase 3a
- [x] Branch remoti `claude/demo-ruoli-locale` e `claude/poc-cap-odata`: già cancellati (verificato il 2/12/2026 con l'API di GitHub, in sola lettura: 404 su entrambi)
- [x] Verifica: lint, typecheck e test come oggi (radice e `server`)
- [x] Commit e push

## Fase 2 · Comandi unici
- [x] `package.json` (radice):
  - [x] `test:all` = test di app e sito (`vitest run`) + test del server (`npm run test:run --prefix server`), entrambi con il reporter `dot` di Vitest (un punto per test; per i test falliti nome e differenze complete) e `--silent=passed-only` (i messaggi in console si vedono solo per i test falliti)
  - [x] `typecheck:all` = `tsc -b --noEmit` + `npm run typecheck --prefix server`
  - [x] `check` = `lint` + `typecheck:all` + `test:all`, in sequenza: si ferma al primo controllo che fallisce, così l'errore resta in fondo all'output
- [x] Test di `shared/`: giravano due volte, in jsdom con `src/test/setup.ts` (radice) e in Node (`server/vitest.config.ts`). Il doppione non controllava niente in più: non usano DOM, alias né `node:sqlite`, e il motore (Node, con lo stesso `Intl`) è lo stesso. Decisione di Niko (opzione B): girano **solo nel server**; `shared/**` è nell'`exclude` di `vite.config.ts`. `npm run test:run` dalla radice non li comprende più: per tutto si usa `npm run test:all`
- [x] Verifica: `npm run check` verde in circa un minuto; con un errore voluto (in un test e nei tipi) l'output indica file, riga e differenza
- [x] Commit e push

## Fase 3 · Avvio in locale con D1 locale e Discord di prova (opzione A)
Oggi `npm run desktop:dev` usa `.env.production`, cioè server e database **online**.

Discord di prova, a cura di Niko (più avanti): un server Discord di prova e un'applicazione bot di prova, invitata solo lì. Il token del bot di prova lo mette Niko in `server/.dev.vars`: l'agente non lo legge mai e non lo chiede.

La fase si divide in due parti.

### Fase 3a · Preparazione senza Discord
Analisi fatta il 2/12/2026 e approvata da Niko; il lavoro si divide in due PR (A: server locale, B: app e sito in locale).

Esito dell'analisi:
- [x] ID del server Discord e dei canali: nel server sono configurabili (`env.DISCORD_*`; canale e ruolo di ogni equipaggio nel database, colonne `discord_channel_id` e `discord_role_id`). **Nell'app no**: `src/config/discordConfig.ts` ha scritti nel codice l'ID del server e dei tre ruoli → si sistema nella PR B
- [x] Permessi del bot di prova, ricavati dal codice (solo chiamate REST, nessun gateway):
  - `GET /guilds/{id}/members/{utente}` e `GET /guilds/{id}/roles`: basta che il bot sia nel server
  - `POST /channels/{id}/messages` nei canali degli equipaggi: **Visualizzare i canali** e **Inviare messaggi** (accesso esplicito se i canali sono privati); perché la menzione notifichi, ruoli degli equipaggi menzionabili oppure **Menzionare @everyone, @here e tutti i ruoli**
  - Developer Portal: invito con scope `bot` (senza `applications.commands`), **nessun intent privilegiato** (il Server Members Intent non serve: si legge un membro alla volta, non l'elenco), «Public Bot» spento
  - Accesso al sito in locale: si prova da `site:dev:local` (`localhost:5174`, reindirizzamento già registrato), non da `127.0.0.1:8787`
- [x] Script in `scripts/`: si riusano adattandoli (`ensureSiteBuild.mjs` così com'è, `prepareLocalServer.mjs` con la configurazione locale, `startOnlineApp.mjs` per `desktop:dev:online`), più un nuovo `startLocalApp.mjs`

#### PR A · Server locale
- [x] `server/wrangler.local.jsonc` (solo sviluppo): D1 locale con ID finto, R2 simulato in locale, ID del server e dei ruoli come segnaposto, **senza** Workers AI e **senza** il binding R2 `remote: true` (escluso solo qui; la rimozione da `wrangler.jsonc` è nel backlog). Test `server/test/localWranglerConfig.test.ts`: stessi `assets` e `run_worker_first` della produzione, nessun `ai` né `remote`, ID del database diverso da quello vero
- [x] `scripts/prepareLocalServer.mjs` (con `ensureSiteBuild.mjs`): migrazioni sul D1 locale con `--local --config wrangler.local.jsonc`
- [x] `server:dev` (dalla radice): migrazioni locali + `wrangler dev` su `127.0.0.1:8787`
- [x] `seed:local` (`server/scripts/seedLocal.ts`, dati in `seedLocalData.ts`): campionato, 6 equipaggi, 4 vetture, 3 tracciati, 2 gare concluse con classifica, qualifiche, cambi pilota e una penalità, una gara in programma, un ticket aperto; date relative a oggi. Canali e ruoli degli equipaggi da `SEED_CREW_CHANNEL_IDS` e `SEED_CREW_ROLE_IDS` del file delle variabili locali (lette solo quelle due chiavi; se mancano restano vuoti)
- [x] Controllo di sicurezza (`server/scripts/localDatabaseGuard.ts`) con test: rifiuta `--remote`, `--env`, `--config`, `--preview`, configurazione locale mancante, ID del database diverso da quello finto o uguale a quello vero, binding `remote: true`; wrangler riceve sempre `--local`
- [x] `server/.dev.vars.example`: token del bot di prova, ID del server e dei ruoli di prova, ID per i dati di esempio, solo segnaposto
- [x] Verifica: `server:dev` parte, `seed:local` scrive i dati, `seed:local -- --remote` rifiutato (codice d'uscita 1), `/health` e `/public/races` rispondono senza accesso; `npm run check` verde
- [x] Commit, push e PR

#### PR B · App e sito in locale
- [x] `src/config/discordConfig.ts`: ID del server e dei ruoli da `VITE_DISCORD_GUILD_ID`, `VITE_DISCORD_ORGANIZATION_ROLE_ID`, `VITE_DISCORD_RACE_CONTROL_ROLE_ID` e `VITE_DISCORD_STEWARDS_ROLE_ID` (l'ID dell'applicazione resta quello vero: opzione A). I valori attuali come predefiniti **solo** per l'installer e `desktop:dev:online`, con un test che verifica che i predefiniti siano identici a quelli di oggi. In `desktop:dev:local`, se mancano gli ID di prova, l'avvio si ferma con un messaggio chiaro: **niente ripiego silenzioso sugli ID veri**
- [x] Corrispondenza dei nomi verificata: `DISCORD_REQUIRED_ROLE_ID` del server è il ruolo Direttore Gara (`raceControlRoleId` in `server/src/auth/authorizeRequest.ts`), cioè `VITE_DISCORD_RACE_CONTROL_ROLE_ID` dell'app
- [x] `scripts/startLocalApp.mjs` → `desktop:dev:local`: da `server/.dev.vars` legge **solo** le chiavi degli ID, per nome; `DISCORD_BOT_TOKEN` e il resto del file non arrivano mai all'ambiente di Vite o Tauri (tutto ciò che è `VITE_*` finisce nell'app compilata). Test che lo verifica
- [x] `scripts/startOnlineApp.mjs` → `desktop:dev:online`
- [x] `desktop:dev` stampa «Usa desktop:dev:local (server locale) o desktop:dev:online (produzione)» ed esce con errore
- [x] `src-tauri/tauri.local.conf.json`: capability HTTP per `http://127.0.0.1:8787/*` solo in sviluppo, non nell'installer (capability scritta nel file, accanto a `default`; usata solo da `tauri dev --config` in `startLocalApp.mjs`). La compilazione Rust non si può provare nel container cloud (mancano GTK/WebKit): la prova è di Niko, con `desktop:dev:local`
- [x] `site:dev:local`: il proxy di `site:dev` verso `127.0.0.1:8787`, configurabile con `LOCAL_SERVER_URL` (senza prefisso `VITE_`, non entra nel sito). Modalità di Vite `local-server`: Vite non accetta `local` come nome
- [x] Commento di `vite.config.ts` aggiornato
- [x] Protezione dell'installer: nella build di produzione, se `VITE_CREW_API_URL` punta a `127.0.0.1` o `localhost`, `vite.config.ts` si ferma con un errore chiaro (test)
- [x] Prova reale che in `desktop:dev:local` `VITE_CREW_API_URL` vale `http://127.0.0.1:8787` e non l'indirizzo di produzione
- [x] In sviluppo l'app mostra in modo visibile a quale server è collegata, anche nella schermata di accesso: etichetta «SERVER LOCALE» in `desktop:dev:local`, etichetta rossa «PRODUZIONE · dati reali» in `desktop:dev:online` (4 lingue), indirizzo in console all'avvio. Solo con `import.meta.env.DEV`, mai nell'installer (verificato sul bundle compilato). L'etichetta (`src/app/ServerModeBadge/`) si carica con `lazy` solo se `import.meta.env.DEV`; i suoi testi in 4 lingue stanno nel componente e non in `src/i18n/messages`, così nell'installer non c'è nemmeno il testo
- [x] Verifica: `npm run check` verde
- [x] Commit, push e PR

#### PR C · Test instabile (anticipata dalla Fase 5)
- [x] Rendere stabile il test «mostra l'errore del server vicino al pulsante» (`src/features/race-results/RaceResults.test.tsx`, punto 24): capire la causa, non aumentare il timeout a caso
  - **causa**: il menu «Campionato» compare subito, vuoto; le opzioni arrivano quando `fetchChampionships` ha risposto e React ha ridisegnato. Il test aspettava solo il menu e sceglieva subito: sotto carico la scelta arrivava prima delle opzioni («Value "Cool1 FIE Championship" not found in options»). Non era un problema di timeout
  - **correzione** (solo nei test): funzione comune `src/test/chooseLoadedOption.ts` (`findMenuWithOption`, `chooseLoadedOption`), che aspetta l'opzione dentro il menu e solo dopo la sceglie o la controlla; `chooseChampionship` la usa nei cinque test di «Nuova gara» che avevano lo stesso schema. Nessun timeout cambiato
  - nella stessa PR anche `src/features/crews/ManageCrews.test.tsx` (vedi Fase 5): stessa causa per il menu dell'auto
- [x] Verifica:
  - prova deterministica, con i campionati che arrivano dopo 200 ms: senza correzione il test fallisce con lo stesso errore, con la correzione passa
  - suite completa della radice, 15 giri di fila con 4 processi che occupano le 4 CPU: il test corretto non è mai fallito (2 giri rossi per altri due test, vedi Fase 5); senza correzione, stessi 15 giri: il test non è fallito, l'errore è raro (prima della correzione era uscito 1 volta su 6 giri)
  - prova a contrario mirata, 36 esecuzioni del gruppo «Nuova gara» (3 giri × 12 in contemporanea su 4 CPU): senza correzione «not found in options» 6 volte (3 in questo test, 3 in «blocca il salvataggio se un equipaggio non ha un'auto»), con la correzione 0
  - `npm run check` verde
- [x] Commit, push e PR

#### Dopo le PR A e B
- [x] Sezione «Ambiente locale» in `CLAUDE.md` (Fase 4) con avvio, dati di esempio e note per il PC Windows di Niko (punto 23)
- [x] Se alla fine della Fase 3 uno degli script in `scripts/` non serve più, cancellarlo: tutti usati da `package.json`, nessuno da cancellare

### Fase 3b · Prova completa con il server e il bot di prova
Parte quando Niko dice che server Discord e bot di prova sono pronti.
- [ ] Niko inserisce in `server/.dev.vars` il token del bot di prova e l'ID del server di prova
- [ ] Dati di esempio collegati ai canali e ai ruoli veri del server di prova
- [ ] Verifica (Niko, sul suo PC): accesso all'app e al sito con un account del server di prova, ruoli riconosciuti, ticket con il messaggio del bot nel canale di prova dell'equipaggio
- [ ] Commit e push

### Servizi in sviluppo locale con l'opzione A

| Servizio | In sviluppo locale |
| --- | --- |
| Accesso Discord (app e sito) | Applicazioni vere, accesso con account del server Discord di prova (reindirizzamenti locali `127.0.0.1:47823` e `localhost:5174` già registrati) |
| Bot dei ruoli e messaggi nei canali | Bot di prova, solo nel server di prova: non legge né scrive nella guild vera |
| Workers AI (traduzione delle penalità) | Nessun binding in locale: traduzioni vuote, come già previsto dal codice |
| R2 (video delle proteste) | Simulato in locale da wrangler; binding remoto escluso |
| Siti di vetture e tracciati | Veri, solo lettura |
| Mappe dei tracciati e YouTube | Caricati dal browser, nessuna alternativa necessaria |

## Fase 4 · CLAUDE.md e docs/
- [x] `CLAUDE.md` (< 200 righe), con dentro:
  - [x] punti 1–8 in forma breve (il 5 per intero, senza aspettare la skill); 11, 13, 14, 15, 18–22, 26; la regola sui test del punto 24
  - [x] una riga di riassunto per 9 (architettura) e 10 (accesso), con rimando a `docs/architettura.md`
  - [x] sezione «Ambiente locale» con il punto 23 e i comandi della Fase 3
  - [x] le regole git complete (solo il proprio branch, mai `main`, conferme, PR con `gh` a fine lavoro, mai il merge), senza rimandi a questo piano
  - [x] «Rilascio e deploy solo su richiesta esplicita di Niko; procedura in docs/rilascio.md»
  - [x] la guida citata a parole («il workflow da seguire è in docs/workflow-agentico.md»), senza import `@`
- [x] `docs/architettura.md`: dettaglio di 9 e 10, con gli ID delle applicazioni Discord; anche il punto 12 (fonti esterne)
- [x] `docs/rilascio.md`: punti 16 e 17 (versione, tag, segreti di GitHub, migrazioni online prima del deploy)
- [x] `docs/decisioni/`: una nota per decisione già presa (regole in `shared/`; Cloudflare Workers + D1; due applicazioni Discord e controllo dell'applicazione del token; PKCE + portachiavi nell'app; ora italiana; fonti esterne con anteprima; aggiornamento automatico firmato), più un indice
- [x] `docs/specs/_template.md` (template della guida, con i controlli ★ di questo progetto)
- [x] `docs/plans/backlog.md`: punto 25 chiuso
- [x] `docs/plans/conoscenze-approvate.md` archiviato («Superato da CLAUDE.md e docs/»), dopo aver verificato che ogni punto ha una destinazione
- [x] Il README resta il manuale per gli utenti; la parte tecnica rimanda a `CLAUDE.md` e `docs/`
- [x] Nessun file in `.claude/rules/`: tutto il materiale approvato sta in `CLAUDE.md` o in `docs/`
- [x] Verifica: `npm run check` verde (nessun codice toccato)
- [x] Commit, push e PR

## Fase 5 · Rete di test di caratterizzazione
Fotografano il comportamento attuale prima di toccare le parti critiche. Nessuna modifica al codice di produzione, salvo il test instabile.
- [x] Il test instabile «mostra l'errore del server vicino al pulsante» (punto 24): anticipato e risolto nella PR C della Fase 3a
- Altri due test instabili sotto carico forte, trovati durante la PR C:
  - [x] `src/features/crews/ManageCrews.test.tsx` › «Modifica rende i campi modificabili e Salva invia i dati controllati» (1 volta su 15 giri della suite sotto carico): **risolto nella PR C**
    - **causa**: il modulo dell'equipaggio ha `key={editing.formKey}` e si ricrea entrando in «Modifica» e dopo il salvataggio; ogni volta il menu dell'auto ricomincia da «Caricamento delle auto…» finché `fetchCars` non risponde. Il test sceglieva l'auto e, dopo il salvataggio, leggeva il menu senza aspettare le opzioni
    - **correzione** (solo nel test): `chooseLoadedOption` per le quattro scelte dell'auto, `findMenuWithOption` per il controllo dopo il salvataggio e per l'elenco delle auto del campionato giapponese
    - **verifica**, con le auto che arrivano dopo 200 ms: senza correzione fallisce («Value "Nissan" not found in options»); con la correzione passa; con la sola correzione della scelta e il vecchio controllo dopo il salvataggio fallisce come nei giri sotto carico (`toHaveDisplayValue`: «Caricamento delle auto…»), quindi servono entrambe le attese
  - [x] Spostato nel backlog («Test lenti di RaceResults e Championships»), fuori dalla Fase 5 per decisione di Niko. `src/features/race-results/RaceResults.test.tsx` › «propone solo gli equipaggi del campionato, segnala i doppioni e salva»: supera i 15 s con la CPU satura (1 volta su 15 giri della suite, sia con sia senza la correzione della PR C; sempre con 12 esecuzioni in contemporanea su 4 CPU); è il test più lungo, da accorciare o dividere, non da allungare il timeout
    - **durata senza carico** (container cloud, 4 CPU): 7,3 / 7,5 / 8,5 s nella suite completa, 7,8 / 7,1 / 7,5 s con il file da solo, cioè circa metà del limite di 15 s. Nella suite c'è anche un test più lento, in `src/features/championships/Championships.test.tsx` («nome, durate con lo stint (fino a tre)…», 9,1 s): da guardare insieme
Piano approvato da Niko il 4/12/2026: i test descrivono il comportamento attuale; un comportamento sospetto non si corregge ma si segnala e va nel backlog come task separato. Il lavoro si divide in tre PR.

### PR 1 · Server (container)
- [x] Catalogo delle rotte `server/test/support/routeCatalog.ts`: tabella «metodo + percorso → ruolo» (`organization`, `raceControl`, `stewards`, `any`, `site`) ed elenco esplicito delle rotte pubbliche; dati di esempio di `seed:local` in `server/test/support/seededEnv.ts`
- [x] Permessi degli endpoint (`server/test/accessMatrix.test.ts`): per ogni rotta dell'app senza token, token non valido, senza ruolo, un token per ruolo e token del sito; Discord non raggiungibile → 503; per ogni rotta del sito senza token, token dell'app, non membro, membro; le rotte pubbliche rispondono senza accesso
- [x] Completezza: ogni percorso possibile di `app.ts` (percorsi scritti per intero, risorse ed espressioni regolari espanse) provato con tutti i metodi; ogni rotta che risponde deve stare nella tabella o tra le pubbliche, e ogni voce del catalogo deve esistere. Con un costrutto nuovo nelle espressioni regolari il test si ferma invece di saltarlo
- [x] Rotte del Worker (`server/test/workerRoutesMatrix.test.ts`): elenco attuale di `run_worker_first`, ogni percorso di `app.ts` e della matrice passa dal Worker, le pagine del sito restano al sito
- [x] Endpoint pubblici delle gare (`server/test/publicRacesApi.test.ts`): elenco dei campi **ammessi** (un campo in più o in meno fa fallire il test) per gara, classifica, qualifiche e meteo; ordine, intestazioni, 404/405; `penaltyMs` = penalità a tempo + cambi pilota, `null` se zero, reprimende e griglia escluse, nessuna mescolanza tra gare
- [x] Prova a contrario (a mano, nulla nel commit): ruolo cambiato in `createRace` (organization → any), `reviewProtest` (stewards → raceControl), `saveWeather` (raceControl → any); rotta finta senza protezione scritta per intero, come risorsa e come ramo di un'espressione regolare; `/protests*` tolto da `run_worker_first`; campo in più nell'elenco pubblico; `penaltyMs` a 0 invece di `null`. Ogni volta il test fallisce
- [x] Comportamenti sospetti trovati: nessuno nuovo. Correzioni di sicurezza in sospeso: vedi gli advisory privati su GitHub
- [x] Verifica: `npm run check` verde
- [x] Commit, push e PR

### PR 2 · Sito (container)
- [x] Accesso al sito (`site/src/auth/siteAuthStore.test.ts`, 52 test): sessione salvata, rinnovo (all'apertura sotto un giorno, per le richieste sotto i 5 minuti, con il limite esatto), uscita forzata su `invalid-grant`, `invalid-request` e `not-guild-member`, nuovi tentativi del profilo (1,5 s e 4 s) e traduzione delle risposte in codici d'errore, inizio dell'accesso (PKCE, `state`, parametri di Discord), pagina di ritorno (`state`, `access_denied`, `returnTo` esterno, una sola volta per pagina), uscita con revoca, `endExpiredSiteSession`, `useSiteAuth`
  - si simula solo `fetch`: le chiamate passano davvero da `siteAuthApi`; lo store si ricarica a ogni test (`vi.resetModules`) perché tiene lo stato nel modulo
  - jsdom non permette di intercettare `location.assign`: i parametri di autorizzazione si leggono da `URLSearchParams.prototype.toString`
- [x] Prova a contrario (a mano, nulla nel commit): rinnovo `invalid-grant` che non cancella i token; controllo di `returnTo` tolto o indebolito; margine delle richieste a 4 minuti e `>=` invece di `>`; nessun rinnovo per le richieste; `state` non controllato; uscita senza revoca; attese dei tentativi cambiate; margine dell'apertura a 12 ore. Ogni volta almeno un test fallisce
- [x] Comportamenti sospetti trovati, nel backlog («Accesso al sito, comportamenti sospetti»): uscita apparente se il rinnovo non risponde, nessun token per le richieste senza archiviazione. Correzioni di sicurezza in sospeso: vedi gli advisory privati su GitHub
- [x] Verifica: `npm run check` verde
- [x] Commit, push e PR

### PR 3 · Rust (dopo la Fase 6, quando la CI esegue `cargo test`)
- [x] Ritorno OAuth (`src-tauri/src/discord_oauth_redirect.rs`, modulo `#[cfg(test)]` in fondo al file, approvato da Niko): il percorso di ritorno passa invariato al frontend con `code`, `state` o `error` (in Rust non si leggono: li legge il codice TypeScript); altri percorsi → 404 e l'attesa continua; richiesta malformata ignorata; pagina finale con l'HTML reso innocuo
- [x] Il controllo «si apre solo l'indirizzo di Discord» è nel backlog: richiede di rifattorizzare il comando Tauri
  - 16 test su connessioni locali vere (`read_redirect_target`, `completed_page`, `escape_html`); l'apertura del browser in `wait_for_redirect` non si prova: si prova ciò che il ciclo fa a ogni connessione (`None` = l'attesa continua)
- [x] Prova a contrario (commit temporaneo, poi revert): `<` non più reso innocuo e 200 al posto di 404 → job rust rosso con i 3 test attesi (esecuzione 47528944743)
- [x] Comportamenti sospetti: riferiti a Niko, nessuno nei documenti
- [x] Verifica: `cargo test` verde in CI
- [x] Commit, push e PR

## Fase 6 · CI su GitHub Actions
- [x] Workflow `ci.yml` su **ogni push** e su **ogni Pull Request verso `main`** (evento `pull_request`, mai `pull_request_target`): `npm ci` (radice e `server`), `npm run check`, build del sito, `cargo test` (Linux)
  - `cargo test` solo se cambiano `src-tauri/`, `package.json` o `ci.yml` (sempre su `main` e nel rilascio), con le librerie di Tauri installate con apt e la cache di Rust (`Swatinem/rust-cache`, salvata solo da `main`)
  - il job «CI completata» riassume gli altri ed è il controllo da rendere obbligatorio: un job Rust saltato conta come riuscito
  - `generate_context!` vuole `dist/`: in CI un `dist/index.html` segnaposto
- [x] Azioni indicate con l'hash del commit, permessi minimi (`contents: read`), anche in `desktop-release.yml`
- [x] Il rilascio (`desktop-release.yml`) parte solo se la CI dello stesso commit è verde: chiama `ci.yml` con `forza_rust` e `build-windows` ha `needs: ci`; `npm install` → `npm ci`
- [ ] Dopo il merge (Niko): in «Protezione main» attivare «Require status checks to pass» con il controllo «CI completata»
- [x] (Anticipata nella Fase 4) Regola in `CLAUDE.md`: a fine lavoro push sul proprio branch e apertura (o aggiornamento) di una PR verso `main` con `gh`; titolo in italiano; descrizione con link alla spec (se c'è), cosa cambia, come è stato verificato, cosa deve provare a mano Niko; mai il merge. Nelle sessioni cloud `gh pr` non funziona (GraphQL bloccato): si usa `gh api repos/Gnuccaria/race-control-dashboard/pulls`
- [x] Verifica: la CI gira verde sul branch, senza Rust (esecuzione 47523095958: Node 2 min, Rust saltato) e con Rust (47523711436: `cargo test` 2 min a cache vuota)
  - prova a contrario: commit temporaneo con lint e Rust rotti apposta → «CI completata» rossa (47523358421, errore di lint ed `E0308`), poi revert
- [x] Commit e push

## Fase 7 · Hook di Claude Code
- [x] Hook `PreToolUse` (`.claude/hooks/protect-migrations.mjs`, regole in `protect-migrations-rules.mjs`): blocca le modifiche alle migrazioni già esistenti in `server/migrations/`, accanto a quello dei file segreti creato in Fase 0
  - «esistente» = file `.sql` già su `origin/main` (senza git: tutti i file della cartella); una migrazione nata nel branch resta modificabile finché non è unita, crearne di nuove resta permesso
  - Edit, Write, MultiEdit e NotebookEdit: si controlla il percorso
  - terminale: stesso parser dell'hook dei segreti; si blocca ogni comando che può scrivere e nomina una migrazione esistente, la cartella o un jolly che ne trova una (`sed -i`, `rm`, `mv`, `cp` sopra, `>`/`>>`, `tee`, `truncate`, `git rm`/`mv`/`checkout`/`restore`, `find -delete`/`-exec`, `xargs` con i nomi dall'input), anche dopo `cd`; `rm -r`/`mv` di una cartella che le contiene (`server`, `.`); codice degli interpreti che le nomina. Consentiti letture (`cat`, `head`, `ls`, `diff`, `git diff`/`log`/`show`/`blame`, `grep`/`rg`, `find` senza azioni, `sed -n`), `git add`/`commit`, `wrangler` e la sorgente di `cp`
  - comando non analizzabile: bloccato
  - test in `.claude/hooks/protect-migrations.test.mjs` (65 casi della tabella, comandi non analizzabili, elenco da `origin/main` su un repository temporaneo, hook come processo, velocità: circa 11 µs per comando); prova a contrario fatta (con due regole rotte falliscono 10 test); prova dal vivo: Edit e `sed -i` su `0001` bloccati
  - limiti che restano: i comandi che non nominano i file (`git reset --hard`, `git stash`, script che li aprono al loro interno), che comunque li riportano a una versione salvata in git; come per i segreti, il codice passato agli interpreti che nomina le migrazioni solo come testo (es. uno script Python che modifica un documento) è bloccato: per i documenti si usa lo strumento di modifica
- [x] Affinare l'hook dei file segreti (`.claude/hooks/protect-secrets.mjs`, regole in `protect-secrets-rules.mjs`), anticipato dopo la Fase 3a: si controllano i percorsi dei file a cui si accede, non il testo dei comandi
  - il comando viene scomposto come fa la shell (virgolette, `$(…)`, backtick, heredoc, redirezioni); contano le parole usate come percorsi, anche con caratteri jolly e graffe
  - non contano le menzioni nel testo: messaggi di commit, `echo`, campi `-f` di `gh api`, testo cercato da `grep`/`rg`, heredoc passati a `cat`; i `$(…)` al loro interno sì
  - il codice passato agli interpreti (`python -c`, `node -e`, heredoc a `python` o `node`) conta se nomina un file protetto come percorso: `import.meta.env` e `process.env` no
  - se il comando non si riesce a scomporre (virgolette o `$(` non chiusi, heredoc senza terminatore, oltre 100.000 caratteri) si blocca
  - chiuse tre falle: `cat ".e""nv.production"`, `cat .*`, `cat server/.d*`
  - test in `.claude/hooks/protect-secrets.test.mjs` (tutti i casi della tabella approvata da Niko, comandi non analizzabili, velocità: circa 3 µs per comando); prova a contrario fatta
  - limite che resta: `grep -r` su tutta la cartella e gli script che leggono i file al loro interno (regola «usa lo strumento di ricerca o `rg`» in `conoscenze-approvate.md`, punto 14)
  - il controllo dei push su `main` è invariato
- [x] Hook `PostToolUse` su file `.ts/.tsx` modificati (`.claude/hooks/lint-edited-file.mjs`): `eslint` sul solo file, circa 0,4 s; errori all'agente con codice 2, avvisi come contesto; niente `--fix` e niente formattazione (il progetto non usa Prettier). Test in `lint-edited-file.test.mjs`; prova dal vivo fatta
- [x] Hook `Stop` (`.claude/hooks/typecheck-on-stop.mjs`): `npm run typecheck:all` (circa 8 s), solo se file `.ts/.tsx`, `tsconfig*` o `package.json` sono cambiati dall'ultimo typecheck riuscito (impronta in `node_modules/.cache/claude-hooks/`; senza modifiche 0,05 s). Rosso: blocca con codice 2 e passa gli errori; con `stop_hook_active` non blocca più (niente cicli) e avvisa Niko con `systemMessage`. Gira in parallelo all'hook Stop dell'ambiente cloud (commit e push), che usa lo stesso meccanismo. I test completi restano alla CI e a `npm run check`. Test in `typecheck-on-stop.test.mjs`; prova con il typecheck vero fatta
- [x] Hook `SessionStart` (`.claude/hooks/install-dependencies.mjs`, voce del backlog, PR a parte): `npm ci --ignore-scripts --no-audit --no-fund` nella radice e in `server/` solo se `node_modules` manca o non ha pacchetti, o se `package-lock.json` è più recente di `node_modules/.package-lock.json` (installazione da zero circa 9 s; se è tutto aggiornato circa 0,03 s). Una riga per cartella a Niko e all'agente; un errore non blocca la sessione. Timeout 90 s per cartella, 200 s per l'hook. L'hook `Stop` senza dipendenze non lancia più `tsc` e dice di installarle. Consentiti senza conferma solo i due `npm ci --ignore-scripts … --no-audit --no-fund`; `npm ci` senza il flag resta con conferma. Test in `install-dependencies.test.mjs`; prova dal vivo fatta (da zero, tutto aggiornato, lock cambiato)
- [x] Permessi senza conferma per i comandi sicuri (elenco approvato da Niko): `npm run check|lint|typecheck|typecheck:all|test:run|test:all|site:build`, `npm run test:run --prefix server`, `npx vitest run`, `npx eslint`, `npx tsc --noEmit`, `git status|diff|log|show|blame|rev-parse|merge-base|ls-files|fetch`, `git branch --show-current`, `gh pr view|checks|diff`, `gh run list|view`. Restano con conferma `gh api`, `rg`, `npm ci`, `npm run build`; aggiunto alle conferme `npm run desktop:dev:online`. Test in `.claude/hooks/settings.test.mjs`
- [x] Verifica: una modifica a una migrazione esistente viene bloccata; `npm run check` verde
- [x] Commit e push

## Fase 8 · Skill e subagent
- [x] Skill `/task` (dalla guida, `disable-model-invocation: true`), con un ultimo passo che fa push e apre (o aggiorna) la PR verso `main` con una descrizione standard: cosa cambia, come è verificato, cosa deve provare a mano Niko
- [x] Skill `/nuovo-endpoint` con il dettaglio del punto 5 (oggi in `CLAUDE.md`, sezione «Convenzioni» e «Trappole note»): rotta in `app.ts`, `withAccess` con il ruolo o `authorizeSiteMember`, prefisso in `run_worker_first`, limite del corpo, codice d'errore in `ERROR_KIND_BY_SERVER_CODE` + `messages.serverErrors` in 4 lingue, test dell'API
- [x] Skill `/migrazione`: file numerato successivo, test, promemoria `db:migrate:remote` prima del deploy
- [x] Skill `/rilascio` (`disable-model-invocation: true`) che segue `docs/rilascio.md` (punti 16 e 17: versione, tag, segreti di GitHub, migrazioni online e deploy), senza copiarne il contenuto
- [x] Subagent `revisore` (sola lettura, checklist della Fase 4 della guida), `tester`, `esploratore`
- [x] Verifica: provare `/task` su un task finto; `npm run check` verde
  - Prova del 5/12/2026 su un piano finto e un branch locale usa e getta, fermata prima di push e PR. Skill e subagent si caricano solo all'avvio della sessione: i passi di `/task` sono stati seguiti a mano e `tester` e `revisore` provati con le loro istruzioni lette dal file. Da rifare con `/task` vero nella prima sessione nuova (Fase 9).
  - Il limite su Bash del `revisore` è solo nelle istruzioni: nella prova ha usato anche `od` (sola lettura) oltre ai comandi git elencati.
- [x] Commit e push

## Fase 9 · Prima funzionalità con il metodo completo
Prime funzionalità: le correzioni di sicurezza registrate negli advisory privati, in ordine di gravità. Nessun rilascio prima della correzione sulla chiave di firma.
- [x] Correzione sulla chiave di firma (advisory privato)
- [x] Controllo di returnTo nella pagina di ritorno del sito (advisory privato): spec `docs/specs/return-to-sicuro.md`, piano `docs/plans/return-to-sicuro.md`
- [x] Limiti di frequenza e cache del referto (advisory privati): spec `docs/specs/protezione-sovraccarico.md`, piano `docs/plans/protezione-sovraccarico.md`
- [x] Capability HTTP ristretta e intestazioni di sicurezza del sito (advisory privato): spec `docs/specs/capability-e-csp.md`, piano `docs/plans/capability-e-csp.md`
- [x] Rinnovo dell'accesso al sito (advisory privato e voce del backlog): spec `docs/specs/rinnovo-accesso-sito.md`, piano `docs/plans/rinnovo-accesso-sito.md`
- [x] Lettura del corpo delle richieste entro il limite (advisory privato): spec `docs/specs/lettura-corpo.md`, piano `docs/plans/lettura-corpo.md`
- [x] L'equipaggio si riconosce solo dall'ID del ruolo collegato (advisory privato): spec `docs/specs/ruolo-equipaggio.md`, piano `docs/plans/ruolo-equipaggio.md`
- [ ] Da qui in poi un branch per funzionalità, creato da `main` aggiornato
- [ ] Scegliere una funzionalità piccola dal backlog (es. una parte del briefing pre-gara)
- [ ] Spec con intervista in `docs/specs/`, piano in `docs/plans/`, task con TDD, revisione con il subagent, commit per task, PR verso `main`
- [ ] Retrospettiva di 5 minuti e aggiornamento di `CLAUDE.md`
- [ ] Togliere da `CLAUDE.md` il rimando a `setup-workflow.md`
