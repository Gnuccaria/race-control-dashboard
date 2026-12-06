# Piano: firma degli aggiornamenti separata dalla compilazione

Spec: `docs/specs/firma-rilascio.md`. Fase 9 di `docs/plans/setup-workflow.md`, prima correzione.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8). Fino al task 7 i rilasci restano bloccati, quindi un `main` con il lavoro a metà non fa uscire nulla.

I passi di Niko su GitHub sono numerati come nella spec (sezione «Cosa deve fare Niko su GitHub, e quando»): 0, T, 1–9.

## Domande della spec, risolte

**1. Compilare senza chiave.** Si toglie `createUpdaterArtifacts` da `src-tauri/tauri.release.conf.json` (resta `targets: ["nsis"]`).
- Con Tauri 2 (senza `v1Compatible`) il file di aggiornamento per Windows è l'installer `-setup.exe` stesso, e `createUpdaterArtifacts: true` serve solo a firmarlo durante la compilazione, per cui richiede la chiave.
- Senza quell'impostazione `tauri build` produce lo stesso `-setup.exe` senza `.sig` e senza chiedere la chiave; il job di firma crea poi il `.sig` con `tauri signer sign`.
- È lo stesso formato della v1.0.1: il suo `latest.json` punta al `-setup.exe` e la firma riguarda quel file.
- Si compila con `npm run tauri -- build --config src-tauri/tauri.release.conf.json` invece di `tauri-action`, che serviva soprattutto a firmare e pubblicare.
- Verifiche: un test sul file di configurazione (task 5) e la prova A, che compila davvero su Windows.

**2. Nome dell'installer.** Tauri lo chiama `Race Control Dashboard_<versione>_x64-setup.exe` (con gli spazi del `productName`), e GitHub, al caricamento, cambia gli spazi in punti.
- Per non dipendere da questa trasformazione, il job di compilazione **rinomina** il file in `Race.Control.Dashboard_<versione>_x64-setup.exe` prima di salvarlo come artifact, cioè lo stesso nome della v1.0.1.
- Artifact, file firmato, nome nella release e `url` di `latest.json` usano tutti lo stesso nome, calcolato da una sola funzione (`installerFileName(version)`) e controllato da un test.

## Già verificato
- 5/12/2026: `npm ci --ignore-scripts` (radice e `server/`) seguito da `npm run check` è verde (809 test), e lo sono anche `npm run site:build` e `npx wrangler --version`. Gli script saltati sono quelli di `esbuild` e `workerd` nel server e di `fsevents` (solo macOS).
- Prova A riuscita sul branch `claude/prova-firma` (esecuzione «Installer desktop» n. 4). Niko ha unito il task 5 prima della prova A, invece che dopo come previsto, e l'ha fatta su un branch apposito: tutti i job verdi, compreso `tauri build` su Windows con `npm ci --ignore-scripts`; pubblicazione saltata; negli artifact installer, `.sig` e `latest.json`; nessuna release.
- Passi di Niko 0, T, 1, 2, 4, 5 e 6 fatti: environment `firma-prova` e `firma-rilascio`, chiave privata fuori dal progetto e nel gestore di password, segreti di repository cancellati.
- 6/12/2026: prova B riuscita da `main` (esecuzione «Installer desktop» n. 5: controlli, compilazione e firma verdi, pubblicazione saltata, nessuna release); poi passo 8, `firma-prova` e chiave di prova cancellati (conferma di Niko).
- Decisione con Niko nel task 7: un avvio a mano da un branch diverso da `main` si ferma nei controlli (`checkReleaseRef.mjs`), invece di nominare `firma-prova`, che GitHub ricreerebbe vuoto e senza approvazione.

## Task

- [x] **0 · Tag vietati all'agente nei permessi**
  - Obiettivo: criterio 16 e decisione 8 della spec. L'agente non può creare né pushare tag; i push normali sui branch `claude/*` restano senza conferma.
  - File:
    - `.claude/settings.json`: togliere da `ask` `Bash(git tag*)`, `Bash(git push *--tags*)` e `Bash(git push origin v*)`, e mettere in `deny` le regole per `git tag`, `git push` con un tag (`origin v*`, `refs/tags/`), `git push --tags` e `git push --follow-tags`, con o senza altre opzioni e con `git -C <cartella>`;
    - `.claude/hooks/settings.test.mjs`: il test «restano con conferma tag…» oggi controlla `Bash(git tag*)` in `ask`. Va cambiato su richiesta esplicita di Niko: i tag passano a `deny`. Nuovi casi: ogni variante dell'elenco qui sopra è coperta da una regola `deny`; `git push origin claude/<branch>` e `git push -u origin claude/<branch>` restano in `allow` e non sono coperti da nessuna regola `deny`;
    - `CLAUDE.md`, sezione «Git»: tag e push di tag vietati all'agente, li crea Niko dal suo PC.
  - Da decidere con Niko al passo 4 di `/task`: le regole `deny` leggono il testo del comando, come quelle su `main`. Per le varianti che non si scrivono come prefisso (per esempio `git push origin HEAD:refs/tags/…`) si può aggiungere un secondo livello nell'hook `.claude/hooks/protect-main-branch.mjs`, che calcola già la destinazione vera dei push. Si propone, non si fa senza conferma.
  - Effetto collaterale da sapere: anche `git tag` usato solo per leggere (elenco dei tag) diventa vietato. Per leggere i tag resta `git ls-remote --tags origin` o `gh api`.
  - Verifica: test prima rossi, poi verdi; `npm run check` verde; prova dal vivo in una sessione nuova (i permessi si caricano all'avvio): `git tag v0.0.0-prova` rifiutato senza conferma, `git push origin <branch claude/*>` accettato.
  - Dipende da: niente. Va fatto per primo.

- [x] **1 · `--ignore-scripts` su ogni `npm ci` dei workflow**
  - Obiettivo: criterio 11 della spec. Nessuno script di installazione npm nella CI e nella compilazione del rilascio.
  - File: `.github/workflows/ci.yml`, `.github/workflows/desktop-release.yml` (il passo «Dipendenze npm» di oggi), `scripts/configGuards.test.mjs` (test: ogni riga `npm ci` nei file di `.github/workflows/` contiene `--ignore-scripts`).
  - Verifica: il test fallisce prima della modifica; `npm run check` verde; CI della PR verde (la CI installa con il flag nuovo).
  - Dipende da: niente.

- [x] **2 · Controllo di tag, versione e commit su `main`**
  - Obiettivo: criteri 10, 13, 14 e la scelta dell'environment del criterio 9. Uno script Node senza dipendenze, `scripts/release/checkReleaseRef.mjs`:
    - con un tag, controlla che sia `v` + la versione di `package.json` e che il commit sia contenuto in `origin/main` (`git merge-base --is-ancestor`), altrimenti esce con errore e con i messaggi della spec;
    - con un avvio a mano, sceglie l'environment (`main` → `firma-rilascio`, altro branch → `firma-prova`);
    - scrive evento, ref, commit, versione ed environment nel riepilogo dell'esecuzione (`GITHUB_STEP_SUMMARY`) e restituisce environment e versione come output (`GITHUB_OUTPUT`).
  - Lo script si collega al workflow nel task 5, così questa PR non cambia il comportamento del rilascio.
  - File: `scripts/release/checkReleaseRef.mjs`, `scripts/release/checkReleaseRef.test.mjs` (repository git temporaneo come in `.claude/hooks/protect-migrations.test.mjs`: tag su un commit di `main`, tag su un commit fuori da `main`, tag diverso dalla versione, avvio a mano da `main` e da un altro branch, riepilogo e output scritti).
  - Verifica: test prima rossi, poi verdi; `npm run check` verde.
  - Dipende da: niente.

- [x] **3 · Mini progetto della CLI di Tauri per il job di firma**
  - Obiettivo: decisione 2 della spec. Una cartella con solo `@tauri-apps/cli` alla stessa versione esatta dell'app (oggi 2.12.4, quella del lockfile della radice), installabile con `npm ci --ignore-scripts`.
  - File: `.github/firma/package.json` (`private: true`, versione esatta senza `^`), `.github/firma/package-lock.json` (generato con `npm install --ignore-scripts` in quella cartella), `scripts/release/signingProject.test.mjs` (stessa versione del lockfile della radice; nessun'altra dipendenza diretta; le dipendenze nel lockfile sono solo `@tauri-apps/cli` e i suoi pacchetti nativi `@tauri-apps/cli-*`).
  - Controllare che `eslint`, `vitest` e `tsc` non entrino in `.github/firma/` (se serve, aggiungerla agli `ignore`/`exclude`).
  - Verifica: test prima rossi, poi verdi; `npm ci --ignore-scripts --prefix .github/firma` e poi `.github/firma/node_modules/.bin/tauri --version` funzionano nel container; `npm run check` verde.
  - Dipende da: niente. È una dipendenza già approvata nell'intervista (stesso pacchetto e stessa versione dell'app), non nuova.

- [x] **4 · Firma, controllo della firma e `latest.json`**
  - Obiettivo: criteri 5, 6 e parte del 12. Script Node senza dipendenze in `scripts/release/`:
    - `installerFileName(version)` → `Race.Control.Dashboard_<versione>_x64-setup.exe`;
    - firma: chiama `.github/firma/node_modules/.bin/tauri signer sign` sul file; la chiave e la password arrivano solo da `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, mai come argomenti;
    - controllo: legge il `.sig` (formato minisign in base64) e verifica con `node:crypto` la firma del file e quella del commento firmato, con la chiave pubblica data (da `plugins.updater.pubkey` o da `TAURI_SIGNING_PUBLIC_KEY`); deve accettare l'algoritmo che usa davvero la CLI di Tauri, cioè Ed25519 con o senza prehash BLAKE2b-512, da accertare con i test;
    - fatto così (decisioni con Niko): la CLI si lancia come `node .github/firma/node_modules/@tauri-apps/cli/tauri.js` (non `.bin/tauri`, che su Windows è un `.cmd`), con `--app-version` come la v1.0.1; il controllo accetta **solo** l'algoritmo `ED` (Ed25519 su BLAKE2b-512) e la versione del rilascio nel commento firmato; uso nel workflow: `node scripts/release/signRelease.mjs --installer <file> --version X.Y.Z --environment <output dei controlli>`;
    - `latest.json`: stessa struttura di quello della v1.0.1 (`version`, `notes`, `pub_date`, `windows-x86_64` e `windows-x86_64-nsis` con `signature` e `url`).
  - File: `scripts/release/signRelease.mjs` (o più moduli piccoli nella stessa cartella), `scripts/release/signRelease.test.mjs`. I test generano una coppia di chiavi con `tauri signer generate --ci` in una cartella temporanea, firmano un file finto e controllano: firma accettata; firma rifiutata con un'altra chiave pubblica, con il file modificato dopo la firma o con il commento firmato alterato; struttura e `url` di `latest.json`; nessun segreto negli argomenti dei comandi lanciati.
  - Verifica: test prima rossi, poi verdi; `npm run check` verde.
  - Dipende da: 3 (la CLI del mini progetto).

- [x] **5 · Workflow in quattro job e compilazione senza chiave**
  - Obiettivo: criteri 1–9, 12 (struttura del workflow) e 15; domanda 1 risolta. Lo script del task 2 (criteri 9, 10, 13 e 14) qui si collega al job dei controlli; firma e controllo della firma (criteri 5 e 6) vengono dal task 4. Nel job di firma lo script del task 4 si chiama **senza** `--cli` (serve solo ai test, che usano la CLI della radice), e nessun passo carica il `.sig` se il controllo fallisce.
  - `.github/workflows/desktop-release.yml`:
    - **controlli** (Linux, sola lettura): `checkReleaseRef.mjs` del task 2, con il checkout completo per avere `origin/main`;
    - **compilazione** (Windows, sola lettura, nessun environment né segreto): `VITE_CREW_API_URL: ${{ vars.VITE_CREW_API_URL }}` nell'`env` del passo di compilazione, come oggi in `tauri-action`; `npm ci --ignore-scripts`, `npm run tauri -- build --config src-tauri/tauri.release.conf.json`, rinomina dell'installer, artifact con scadenza di 7 giorni;
    - **firma** (Linux, sola lettura, `environment:` dall'output dei controlli): checkout ridotto agli script e alla configurazione che servono, `npm ci --ignore-scripts --prefix .github/firma`, firma, controllo, `latest.json`, artifact;
    - **pubblicazione** (Linux, solo per i tag, `contents: write`, nessun environment): `gh release create vX.Y.Z --verify-tag` con i tre file, lo stesso titolo e lo stesso testo di oggi;
    - commento in testa aggiornato: i segreti stanno negli environment e l'avvio a mano fa solo la prova.
  - `src-tauri/tauri.release.conf.json`: senza `createUpdaterArtifacts`.
  - Test in `scripts/configGuards.test.mjs` (o in un file nuovo `scripts/release/releaseWorkflow.test.mjs`), che leggono il testo del workflow diviso per job come fa già `configGuards.test.mjs`, senza dipendenze nuove: `environment:` solo nel job di firma; segreti di firma solo lì; nel job di compilazione `VITE_CREW_API_URL` presa da `vars.VITE_CREW_API_URL` e nessun `secrets.`; `contents: write` solo nella pubblicazione; pubblicazione solo con `github.ref_type == 'tag'`; `--verify-tag`; nessun `tauri-action`; la configurazione di rilascio senza `createUpdaterArtifacts`. Se leggere il testo risulta troppo fragile, chiedere a Niko se aggiungere un parser YAML come dipendenza di sviluppo.
  - Verifica: test prima rossi, poi verdi; `npm run check` verde; CI della PR verde. Poi, con la PR aperta, **passi di Niko 0, T, 1, 2 e prova A (passo 3)**, con l'esito atteso nella «Prova manuale» della spec: in particolare la compilazione verde e `VITE_CREW_API_URL` impostata nell'intestazione del passo di compilazione. Se la prova A fallisce, si corregge nella stessa PR e si ripete. Poi **passi di Niko 4, 5 e 6** (environment `firma-rilascio`, chiave fuori dal progetto, segreti di repository cancellati). Merge di Niko solo dopo la prova A riuscita e i passi 4–6.
  - Dipende da: 1, 2, 3, 4.

- [x] **6 · Documenti del rilascio**
  - Obiettivo: documentazione allineata al workflow nuovo, prima della prova B.
  - File:
    - `docs/rilascio.md`: segreti negli environment, Tag ruleset, avvio a mano solo prova, dove sta la chiave e come reinserirla; la sezione «Approvare la firma» c'è già. Il passo del tag diventa: l'agente prepara versione, PR e controlli, poi **si ferma** e indica a Niko i due comandi esatti da lanciare sul suo PC, `git tag vX.Y.Z` da `main` aggiornato (`git checkout main` e `git pull` prima) e `git push origin vX.Y.Z`, con la versione già scritta;
    - `.claude/skills/rilascio/SKILL.md`: stesso cambiamento nella parte sull'app (oggi «tag uguale alla versione con la `v`» fatto dall'agente con conferma). L'agente si ferma dopo i controlli e mostra i due comandi; dopo il push del tag da parte di Niko segue l'esecuzione e ricorda cosa controllare prima di «Approve». Il blocco sulla casella della Fase 9 resta;
    - `docs/decisioni/0008-firma-separata-e-approvazione.md` (nuova) e il rimando in `0007`, togliendo da `0007` la riga sulle correzioni in sospeso;
    - `CLAUDE.md`: la riga del rilascio nei «Comandi» cita l'approvazione nella firma (i tag sono già stati sistemati nel task 0);
    - commenti in testa a `desktop-release.yml`, se non sono già allineati nel task 5;
    - `docs/specs/firma-rilascio.md`: precisare nella spec (decisione 3) che con `--ignore-scripts` vengono saltati anche gli script di `esbuild` e `workerd`, verificati non necessari;
    - aggiunto durante la revisione: `README.md`, sezione «Rilasciare una nuova versione dell'app», che indicava ancora i segreti di repository e il tag creato con `git push --tags`.
  - Verifica: rilettura contro la spec e il workflow unito; `npm run check` verde.
  - Dipende da: 5 unito.

- [x] **7 · Chiusura dopo la prova B**
  - Prima di iniziare: **passi di Niko 7 e 8**, cioè prova B da `main` riuscita, poi cancellazione di `firma-prova` e della chiave di prova. Se Niko non conferma la prova B riuscita, fermarsi.
  - Obiettivo: spuntare la casella della Fase 9 sulla correzione della chiave di firma in `docs/plans/setup-workflow.md` (passo di Niko 9, fatto con questa PR, che Niko unisce), così `/rilascio` può ripartire.
  - File: `docs/plans/setup-workflow.md`, `docs/plans/backlog.md` (la voce «Correzioni di sicurezza in sospeso» resta, perché gli advisory sono più di uno).
  - Togliere da `docs/rilascio.md` la prova con `firma-prova` (environment cancellato nel passo 8): la voce in «Approvare la firma», il punto in «Prova senza pubblicare» e l'environment in «Cosa deve esserci su GitHub». Al loro posto, scrivere cosa succede davvero con un avvio a mano da un branch diverso da `main`, ora che `checkReleaseRef.mjs` sceglie ancora `firma-prova` per quei branch, e decidere con Niko se lo script debba rifiutarli. (Deciso: si fermano nei controlli, vedi «Già verificato».)
  - Verifica: lo stesso `git grep` del blocco di `.claude/skills/rilascio/SKILL.md`, cioè il testo della casella della Fase 9 cercato in `docs/plans/`, trova esattamente una riga, spuntata (per questo qui il testo della casella non si ripete); `npm run check` verde.
  - Dipende da: 6 unito, prova B riuscita.

## Dopo il piano
- Primo rilascio vero con `/rilascio`:
  - l'agente prepara versione, PR e controlli, poi si ferma e indica i due comandi;
  - Niko unisce la PR della versione, lancia sul suo PC `git tag vX.Y.Z` da `main` aggiornato e `git push origin vX.Y.Z`;
  - alla firma Niko controlla l'esecuzione prima di «Approve» (spec, «Prima di approvare»);
  - alla fine Niko verifica che l'app v1.0.1 installata si aggiorni.
