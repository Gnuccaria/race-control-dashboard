# Spec: firma degli aggiornamenti separata dalla compilazione

★ = controllo specifico di questo progetto, da compilare sempre.

## Obiettivo
Oggi l'installer dell'app viene compilato e firmato nello stesso passo del workflow «Installer desktop», e la release si pubblica senza nessuna approvazione. Con questo lavoro la chiave di firma degli aggiornamenti è disponibile solo nel passo di firma: la compilazione avviene senza chiave, la firma è un job a sé che parte solo con l'approvazione di Niko, e la pubblicazione è un altro job ancora, senza chiave. Le app già installate continuano ad accettare gli aggiornamenti, perché la chiave resta la stessa.

## Fuori ambito
- Cambiare la chiave di firma o la chiave pubblica in `src-tauri/tauri.conf.json`.
- Certificato di firma di Windows (Authenticode), installer per macOS o Linux.
- Pubblicazione del server e del sito (`npm run deploy`): restano come sono.
- Il controllo dell'aggiornamento dentro l'app (`src/features/updates/`): non cambia.
- Dependabot per le azioni di GitHub e le altre voci del backlog.
- Le altre correzioni registrate negli advisory privati.

## User story
Come Organizzazione (Niko, che rilascia l'app) voglio che la chiave di firma si possa usare solo nel passo di firma e solo dopo la mia approvazione, per essere sicuro che un aggiornamento accettato dalle app degli ufficiali sia passato da me.

## Decisioni prese nell'intervista
1. Quattro job dopo la CI: **controlli** (tag, versione, commit su `main`) → **compilazione** (senza chiave) → **firma** (unico job nell'environment protetto) → **pubblicazione** (senza chiave). L'approvazione è sul job di firma, quindi arriva quando CI, controlli e compilazione sono già verdi.
2. Il job di firma installa solo la CLI di Tauri, da un mini progetto a parte con un suo `package.json` e `package-lock.json` (solo `@tauri-apps/cli`, stessa versione dell'app), con `npm ci --ignore-scripts`.
3. `npm ci --ignore-scripts` nella compilazione del rilascio e nei job Node della CI. Oggi nessuna dipendenza ne ha bisogno su Windows e Linux: nell'app l'unico pacchetto con script di installazione è `fsevents`, che si installa solo su macOS. Nel server `--ignore-scripts` salta anche gli script di `esbuild` e `workerd`: verificato che non servono, perché `npm run check`, `npm run site:build` e `npx wrangler --version` restano verdi (piano, «Già verificato»).
4. Verifica: test automatici (D), prova sul branch con una chiave di prova (A) prima del merge, prova da `main` con la chiave vera senza release (B) dopo il merge.
5. L'avvio a mano del workflow fa **solo la prova**: compila, firma, controlla e non pubblica. Le release vere partono solo dal tag `vX.Y.Z`, creato da Niko (decisione 8).
6. Stessa chiave di oggi: Niko ha il file della chiave privata e la password (verificato il 5/12/2026 con il confronto della chiave pubblica e una firma di prova in locale). I segreti si reinseriscono nell'environment, poi si cancellano quelli a livello di repository, prima del merge.
7. Dopo averla inserita nell'environment, la chiave privata esce dalla cartella del progetto e va in un gestore di password o su un supporto offline, insieme alla password.
8. I tag di rilascio li crea **sempre Niko dal suo PC, mai l'agente**:
   - i push dalla sessione cloud potrebbero risultare fatti con l'account amministratore di Niko, e allora il Tag ruleset da solo non fermerebbe l'agente;
   - per questo nei permessi di Claude Code la creazione e il push dei tag sono vietati (`deny`), non solo da confermare;
   - l'agente prepara versione, PR e controlli, poi si ferma e indica a Niko i due comandi da lanciare sul suo PC: `git tag vX.Y.Z` da `main` aggiornato e `git push origin vX.Y.Z`;
   - su GitHub i tag `v*` li possono creare, spostare e cancellare solo gli amministratori del repository (Tag ruleset), e il workflow controlla anche che il commit del tag sia su `main`, per fermare gli errori.

## Limiti
- La separazione protegge **la chiave**, non **l'installer**. Se una dipendenza compromessa alterasse la compilazione, il risultato verrebbe comunque firmato dopo l'approvazione: Niko approva il rilascio di un commit, non può controllare il contenuto dell'installer.
- Contro questo le difese restano quelle a monte della firma: dipendenze fissate dai lockfile con le loro impronte, `npm ci --ignore-scripts` e CI obbligatoria, sia per le PR verso `main` sia prima di ogni rilascio. I build script di Cargo fanno parte della compilazione Rust e restano.
- Il controllo del commit su `main` (criterio 13) serve contro gli errori, non contro chi ha accesso in scrittura: la protezione vera dei tag è la regola del Tag ruleset.
- Il Tag ruleset distingue gli amministratori dagli altri, non Niko da un agente che usa le sue credenziali: contro questo vale il divieto nei permessi di Claude Code (criterio 16). Quel divieto legge il testo dei comandi, quindi è un controllo dell'agente, non una barriera per chi ha accesso al PC o all'account.

## Criteri di accettazione
1. Dato un tag `vX.Y.Z` uguale alla versione di `package.json`, quando parte «Installer desktop», allora la CI completa gira prima di tutto, e se non è verde non parte nient'altro (come oggi).
2. Dato il job di compilazione, allora:
   - gira su Windows con permessi di sola lettura e senza accesso a nessun segreto di firma;
   - installa con `npm ci --ignore-scripts`;
   - produce l'installer NSIS `-setup.exe` non firmato per l'aggiornamento;
   - riceve `VITE_CREW_API_URL` dalla variabile di repository (`vars.VITE_CREW_API_URL`), come oggi `tauri-action`, e nessun segreto;
   - lo conserva come artifact dell'esecuzione, con una scadenza breve (7 giorni).
3. Dato il job di firma, allora:
   - è l'unico job del workflow collegato a un environment e l'unico che riceve `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`;
   - gira su Linux, con permessi di sola lettura;
   - non installa le dipendenze dell'app: solo il mini progetto della CLI di Tauri, con `npm ci --ignore-scripts`;
   - non esegue codice preso dagli artifact: legge l'installer solo come file da firmare.
4. Dato il job di firma, quando parte, allora GitHub chiede l'approvazione di Niko, e senza approvazione non si firma e non si pubblica nulla.
5. Dato l'installer firmato, allora il job di firma controlla la firma prima di consegnarla:
   - per tag e `main`, con la chiave pubblica di `plugins.updater.pubkey` di `src-tauri/tauri.conf.json`, la stessa con cui controllano le app installate;
   - ~~in modalità prova su un altro branch, con la chiave pubblica di prova dell'environment `firma-prova`.~~ *(Superato. Aggiornato il 6/12/2026, task 7 del piano: dopo la prova B `firma-prova` è stato cancellato e gli altri branch si fermano nei controlli, vedi criterio 9; la firma si controlla quindi sempre con la chiave delle app.)*

   Se il controllo fallisce, il job fallisce e non si pubblica nulla.
6. Dato l'installer firmato, allora il job di firma prepara `latest.json` con la stessa struttura di quello della v1.0.1: `version`, `notes`, `pub_date` e le voci `windows-x86_64` e `windows-x86_64-nsis` con `signature` e `url` (`https://github.com/Gnuccaria/race-control-dashboard/releases/download/vX.Y.Z/<nome dell'installer>`).
7. Dato un tag, quando la firma è riuscita, allora il job di pubblicazione crea la release pubblica `vX.Y.Z` con installer, `.sig` e `latest.json`, con lo stesso titolo e lo stesso testo di oggi. È l'unico job con permesso di scrittura sul repository, e non vede la chiave.
8. Dato un avvio a mano («Run workflow»), allora si fanno CI, compilazione, firma e controllo della firma, e **nessuna release**: installer firmato e `latest.json` restano solo come artifact dell'esecuzione.
9. ~~Dato un avvio a mano, allora l'environment si sceglie dal branch: `main` usa `firma-rilascio`, ogni altro branch usa `firma-prova`.~~ Un tag usa sempre `firma-rilascio`.
   *Superato. Aggiornato il 6/12/2026 (task 7 del piano, dopo la prova B e la cancellazione di `firma-prova`):* un avvio a mano da un branch diverso da `main` si ferma nel job dei controlli, prima di compilazione e firma, con un messaggio che dice il branch. Così nessun job nomina più un environment che non esiste, che GitHub ricreerebbe vuoto e senza approvazione.
10. Dato un tag diverso da `v` + la versione di `package.json`, allora il workflow si ferma prima della compilazione (e quindi prima della firma), con un messaggio che dice le due versioni.
11. Dato un job Node della CI (`ci.yml`) o la compilazione del rilascio, allora ogni `npm ci` ha `--ignore-scripts`.
12. Dati i test automatici (criterio D), allora girano nella CI normale, senza Windows e senza chiavi vere, e controllano:
    - la firma e il controllo della firma con una coppia di chiavi generata dentro il test, compreso il rifiuto di una firma fatta con un'altra chiave o di un file modificato dopo la firma;
    - la struttura di `latest.json`;
    - nel workflow: environment solo nel job di firma, segreti di firma solo lì, permesso di scrittura solo nella pubblicazione, `--ignore-scripts` su ogni `npm ci`, pubblicazione solo per i tag, `VITE_CREW_API_URL` da `vars.VITE_CREW_API_URL` nel job di compilazione;
    - che la versione della CLI di Tauri del mini progetto di firma sia la stessa dell'app;
    - il controllo del criterio 13, su un repository git temporaneo: un tag su un commit di `main` passa, un tag su un commit fuori da `main` si ferma.
13. Dato un tag, prima della compilazione (e quindi prima della firma), allora il workflow controlla che il commit del tag sia contenuto in `origin/main`. Se non lo è, si ferma con un messaggio chiaro: «Il tag vX.Y.Z punta al commit … che non è su main: i rilasci si fanno solo da main aggiornato».
14. Dato un tag o un avvio a mano, allora il primo job scrive nel riepilogo dell'esecuzione l'evento, la ref (tag o branch), il commit, la versione di `package.json` e l'environment che userà la firma, così Niko li vede prima di approvare.
15. Dato il job di pubblicazione, allora crea la release solo su un tag che esiste già (`gh release create --verify-tag`): non crea mai tag da sé.
16. Dato l'agente (Claude Code) in questo progetto, quando prova a creare o pushare un tag (`git tag`, `git push` con un tag, `git push --tags`, `git push --follow-tags`), allora il comando è vietato dai permessi (`deny`), mentre i push normali sui branch `claude/*` continuano a passare senza conferma. Un test sui permessi controlla entrambe le cose.

## Prima di approvare (Niko)
Quando il job di firma chiede l'approvazione, nella pagina dell'esecuzione (e nel riepilogo del criterio 14) controllare:
- **Rilascio:** evento `push`, ref uguale al tag `vX.Y.Z` appena creato e versione uguale a quella del rilascio; environment `firma-rilascio`.
- **Prova B:** evento `workflow_dispatch`, ref `main`; environment `firma-rilascio`.
- **Prova A:** evento `workflow_dispatch`, ref uguale al branch della PR; environment `firma-prova`. *(Fatta il 6/12/2026, esecuzione n. 4; dopo la cancellazione di `firma-prova` un avvio a mano da un branch non arriva più alla firma.)*

Se l'esecuzione parte da altro (un altro tag, un altro branch, un evento inatteso, un'esecuzione che non hai avviato tu), **Reject**. La stessa regola va in `docs/rilascio.md`.

## Casi limite ed errori
- Niko non approva o rifiuta: il job di firma non parte, e non si firma e non si pubblica nulla. Dopo 30 giorni GitHub chiude l'attesa da solo. Per riprovare, «Re-run all jobs» dalla pagina dell'esecuzione: il tag non si sposta.
- Segreti mancanti o password sbagliata nell'environment: la firma fallisce con l'errore della CLI e non si pubblica nulla. I segreti li sistema Niko.
- Firma che non corrisponde alla chiave pubblica delle app (per esempio la chiave sbagliata in `firma-rilascio`): il controllo del criterio 5 ferma il workflow prima della pubblicazione. Senza questo controllo, le app installate rifiuterebbero l'aggiornamento.
- Una dipendenza nuova che ha bisogno di uno script di installazione: la CI di quella PR fallisce, e si decide lì, non al rilascio.
- ~~Avvio a mano da un branch diverso da `main` e da `claude/*`: l'environment `firma-prova` non lo permette, e il job di firma non parte.~~ *(Superato. Aggiornato il 6/12/2026: da ogni branch diverso da `main`, `claude/*` compresi, l'esecuzione si ferma nei controlli; vedi criterio 9.)*
- Tag pubblicato da un commit che non è su `main`: il workflow si ferma prima della compilazione (criterio 13).
- Tag creato, spostato o cancellato da chi non è amministratore: lo rifiuta GitHub (Tag ruleset).
- L'agente prova a creare o pushare un tag: il comando è vietato dai permessi (criterio 16). I tag di rilascio li crea sempre Niko dal suo PC (decisione 8), anche se un push dalla sessione cloud sarebbe accettato da GitHub.
- Release con lo stesso tag già esistente: la pubblicazione fallisce e non sovrascrive nulla.
- Artifact scaduti tra compilazione e approvazione (oltre 7 giorni): la firma fallisce. Per riprovare, «Re-run all jobs», che ricompila: il tag non si sposta.
- `VITE_CREW_API_URL` mancante nelle variabili di repository: la compilazione si ferma apposta (`vite.config.ts`), prima della firma.

## Vincoli tecnici
- Le azioni nuove si fissano all'hash del commit, come le altre. Per creare la release si usa `gh release create`, già presente sui runner di GitHub, invece di un'azione di terze parti.
- Il workflow resta `.github/workflows/desktop-release.yml`, con il nome «Installer desktop», e la CI resta richiamata con `forza_rust: true`.
- `workflow_dispatch` ha bisogno che il file sia già su `main`, e lo è già. La prova A avvia la versione del branch.
- Il controllo della firma usa solo `node:crypto` (Ed25519 e BLAKE2b-512, il formato minisign usato da Tauri), senza dipendenze nuove.
- Il mini progetto di firma sta in una cartella a sé, per esempio `.github/firma/`. Lì non deve entrare nessun'altra dipendenza.
- `src-tauri/tauri.release.conf.json`: la compilazione non deve più provare a firmare (oggi `createUpdaterArtifacts: true` richiede la chiave). Da verificare nella prova A che l'installer prodotto senza chiave, firmato dopo, venga accettato con lo stesso formato della v1.0.1.
- Nessun segreto nei log: la CLI riceve la chiave solo dalle variabili d'ambiente del passo di firma, mai come argomento di un comando.
- ★ Regole in `shared/`, ricontrollate dal server: non si applica (nessuna regola dell'app).
- ★ Testi in 4 lingue: no (nessun testo visibile nell'app o nel sito).
- ★ Schema del database: migrazione nuova? No.
- ★ Endpoint nuovi: no.
- ★ README da aggiornare: no (per chi usa l'app non cambia niente).

## Impatto sul codice esistente
- `.claude/settings.json` e `.claude/hooks/settings.test.mjs`: creazione e push dei tag da `ask` a `deny`.
- `.github/workflows/desktop-release.yml`: quattro job (controlli, compilazione, firma, pubblicazione) al posto di `build-windows`, modalità prova sull'avvio a mano.
- `.github/workflows/ci.yml`: `--ignore-scripts` su ogni `npm ci`.
- `src-tauri/tauri.release.conf.json`: compilazione senza firma.
- Nuovi: il mini progetto della CLI di Tauri (`package.json` e `package-lock.json`), lo script che controlla tag, versione e commit su `main`, lo script che firma, controlla e prepara `latest.json`, e i relativi test.
- `docs/rilascio.md`: approvazione nel job di firma e cosa controllare prima di approvare, environment al posto dei segreti di repository, Tag ruleset, tag creato sempre da Niko dal suo PC, modalità prova, dove sta la chiave.
- `.claude/skills/rilascio/SKILL.md`: per l'app, l'agente prepara versione, PR e controlli, poi si ferma e indica a Niko i due comandi del tag.
- `docs/decisioni/`: nuova decisione 0008 sulla firma separata e l'approvazione; 0007 rimanda a 0008.
- `CLAUDE.md`: nella sezione «Git», tag e push di tag passano da «chiedono sempre conferma» a «vietati all'agente: li crea Niko dal suo PC»; la riga sul rilascio cita l'approvazione nella firma.
- La skill `/rilascio` rimanda già a `docs/rilascio.md`; il blocco sulla casella della Fase 9 resta finché Niko non la spunta.

## Cosa deve fare Niko su GitHub, e quando
I passi qui sotto si fanno una volta sola. Dopo, a ogni rilascio: i due comandi del tag dal PC di Niko (decisione 8) e un clic su «Approve» quando il job di firma lo chiede. Le PR normali non chiedono niente.

**Subito, prima di qualsiasi cancellazione:**

0. Verificare di avere chiave privata e password salvate in un posto sicuro fuori da GitHub (gestore di password o supporto offline), e di poterle aprire da lì. Senza questa copia non si cancella nessun segreto.

**Prima del merge della PR del workflow (in qualsiasi momento, anche subito):**

T. Tag ruleset sui tag di rilascio: Settings → Rules → Rulesets → New ruleset → **New tag ruleset**.
   - Ruleset name: `Tag di rilascio`.
   - Enforcement status: **Active**.
   - Bypass list: Add bypass → **Repository admin**, modalità **Always allow**. In un repository personale GitHub propone i ruoli e non le singole persone: l'unico amministratore è Niko. Non aggiungere altri ruoli (Maintain, Write) né deploy key.
   - Target tags: Add target → **Include by pattern** → `v*`.
   - Rules: spuntare **Restrict creations**, **Restrict updates** e **Restrict deletions**; lasciare spuntato **Block force pushes**. Nient'altro.
   - Create. Da lì in poi solo un amministratore può creare, spostare o cancellare un tag `v*`.

**Prima del merge, con la PR del workflow aperta e la CI verde:**
1. Chiave di prova: sul PC, fuori dalla cartella del progetto, `npm run tauri -- signer generate -w <percorso fuori dal progetto>`, con una password nuova.
2. Environment `firma-prova` (Settings → Environments → New environment):
   - Required reviewers: Niko.
   - Deployment branches and tags: «Selected», regola `claude/*`.
   - Secrets: `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` della chiave di prova.
   - Variable: `TAURI_SIGNING_PUBLIC_KEY`, la chiave pubblica di prova.
3. Prova A: Actions → «Installer desktop» → Run workflow sul branch della PR, poi approvare dopo i controlli di «Prima di approvare». Esito atteso nella «Prova manuale».
4. Environment `firma-rilascio`:
   - Required reviewers: Niko.
   - «Prevent self-review» spento: Niko è l'unico revisore ed è anche chi avvia il rilascio.
   - «Allow administrators to bypass configured protection rules» spento.
   - Deployment branches and tags: «Selected», tag `v*` e branch `main`.
   - Secrets: `TAURI_SIGNING_PRIVATE_KEY` (il contenuto del file della chiave privata attuale) e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
5. Togliere la chiave privata dalla cartella del progetto, ora che la copia del passo 0 è al sicuro. Il `.key.pub` può restare.
6. Cancellare i segreti a livello di repository `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (Settings → Secrets and variables → Actions → Repository secrets). La variabile `VITE_CREW_API_URL` resta.

**Merge della PR** (Niko).

**Dopo il merge, prima del primo rilascio vero:**
7. Prova B: Run workflow da `main`, poi approvare dopo i controlli di «Prima di approvare». Esito atteso nella «Prova manuale».
8. Pulizia: cancellare l'environment `firma-prova` e la chiave di prova dal PC.
9. Spuntare la casella «Correzione sulla chiave di firma» della Fase 9 con una PR. Solo da lì `/rilascio` riparte.

I segreti si possono reinserire o aggiornare quando si vuole, dalla copia nel gestore di password: environment `firma-rilascio` → segreto → «Update».

## App già installate
- Continuano ad accettare gli aggiornamenti: la chiave privata è la stessa di oggi, e la chiave pubblica in `tauri.conf.json` non cambia. Cambia solo dove e quando la chiave viene usata.
- Il controllo del criterio 5 usa la stessa chiave pubblica delle app, quindi un aggiornamento che le app rifiuterebbero non viene pubblicato.
- `latest.json` resta allo stesso indirizzo (`releases/latest/download/latest.json`) e con la stessa struttura.
- Prova finale: al primo rilascio vero dopo la correzione, un'app già installata (v1.0.1) deve proporre l'aggiornamento all'avvio e installarlo.

## Prova manuale (Niko)
- **Prova A (sul branch, chiave di prova).** Run workflow → la CI è verde → la compilazione è verde, e nell'intestazione del passo di compilazione `VITE_CREW_API_URL` risulta impostata con l'indirizzo del server (senza, `vite.config.ts` fermerebbe la build) → il job di firma aspetta l'approvazione → dopo l'approvazione è verde → negli artifact ci sono installer, `.sig` e `latest.json` → non è nata nessuna release e nessun tag. Nel log della compilazione non compaiono variabili di firma.
- **Prova B (da `main`, chiave vera).** Come la A, con l'environment `firma-rilascio`: il controllo della firma con la chiave pubblica di `tauri.conf.json` passa, e non nasce nessuna release.
- **Primo rilascio vero** (con `/rilascio`, dopo la casella spuntata): l'agente prepara versione, PR e controlli e si ferma; Niko unisce la PR, crea e pusha il tag dal suo PC, controlla l'esecuzione e approva. Release `vX.Y.Z` pubblicata con i tre file, e l'app v1.0.1 installata sul PC si aggiorna al prossimo avvio.
- **Divieto dei tag per l'agente** (task 0 del piano): in una sessione di Claude Code, `git tag v0.0.0-prova` viene rifiutato dai permessi senza chiedere conferma, mentre `git push origin claude/<branch>` passa.

## Domande aperte
Nessuna. Le due domande sulla compilazione senza chiave e sul nome dell'installer sono risolte in `docs/plans/firma-rilascio.md`, nella sezione «Domande della spec, risolte».
