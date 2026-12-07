# Rilascio dell'app e pubblicazione del server

Si fa **solo su richiesta esplicita di Niko**. Migrazioni online e deploy chiedono sempre conferma.
I tag di rilascio li crea **sempre Niko dal suo PC**: all'agente creare o pushare un tag è vietato dai permessi (decisione [0008](decisioni/0008-firma-separata-e-approvazione.md)).
La skill `/rilascio` segue questa procedura e non parte finché nel piano è aperta la correzione sulla chiave di firma.

## Prima di tutto
- `npm run check` verde sul commit da rilasciare, e la CI (`.github/workflows/ci.yml`) verde su `main`.
- Il lavoro è già su `main` tramite PR: si rilascia da `main` aggiornato, mai da un branch.

## Pubblicare server e sito
Dalla cartella `server`, in quest'ordine:

1. `npm run db:migrate:remote`: applica al D1 online le migrazioni nuove di `server/migrations/`. Va fatto **prima** del deploy: il codice nuovo può aver bisogno delle colonne nuove.
2. `npm run deploy`: il `predeploy` ricostruisce il sito (`npm run site:build` dalla radice), poi `wrangler deploy` pubblica Worker e sito insieme.

## Rilasciare una nuova versione dell'app desktop
1. Versione in `package.json` **e** `package-lock.json` (es. `npm version 1.1.0 --no-git-tag-version`, che aggiorna entrambi). `src-tauri/tauri.conf.json` la legge da `package.json`: non si tocca.
2. Commit della versione, PR verso `main`, controlli verdi. Qui l'agente **si ferma** e indica a Niko i comandi da lanciare sul suo PC, con la versione già scritta.
3. Niko unisce la PR, poi dal suo PC, nella cartella del progetto:
   - `git checkout main` e `git pull`, per avere `main` aggiornato;
   - `git tag v1.1.0`: tag uguale alla versione, con la `v` davanti;
   - `git push origin v1.1.0`.
4. Il tag avvia `.github/workflows/desktop-release.yml` («Installer desktop»):
   1. la CI completa sullo stesso commit (con `cargo test`); se non è verde non parte nient'altro;
   2. **controlli**: tag uguale alla versione di `package.json` e commit del tag su `main`, altrimenti si ferma con un messaggio che dice il problema; scrive nel riepilogo dell'esecuzione evento, ref, commit, versione ed environment della firma;
   3. **compilazione** su Windows, senza nessun segreto: produce l'installer non firmato;
   4. **firma**: aspetta l'approvazione di Niko (vedi «Approvare la firma»), poi firma l'installer, controlla la firma con la chiave pubblica delle app e prepara `latest.json`;
   5. **pubblicazione**: crea la release `vX.Y.Z` con installer, `.sig` e `latest.json`. Le app installate si aggiornano al prossimo avvio.
5. Se qualcosa fallisce prima della pubblicazione non esce nulla, e il tag non si sposta né si ricrea:
   - se serve una correzione nel codice: PR con la correzione e con una **nuova versione** di patch (es. da `1.1.0` a `1.1.1`), poi Niko crea e pusha il tag della versione nuova come al passo 3. Il tag vecchio resta senza release;
   - se l'approvazione è scaduta o è stata rifiutata per sbaglio, o se gli artifact sono scaduti (oltre 7 giorni): «Re-run all jobs» dalla pagina dell'esecuzione, che ricompila lo stesso commit.

## Approvare la firma
Il job di firma parte solo dopo l'approvazione di Niko (Actions → l'esecuzione → «Review deployments»). Senza approvazione non si firma e non si pubblica nulla; dopo 30 giorni GitHub chiude l'attesa da solo.

Prima di cliccare **Approve**, controllare nella pagina dell'esecuzione e nel suo riepilogo:
- **Rilascio:** evento `push` e ref uguale al tag `vX.Y.Z` appena creato, con la versione del rilascio; environment `firma-rilascio`.
- **Prova da `main`:** evento `workflow_dispatch` e ref `main`; environment `firma-rilascio`.

Se l'esecuzione parte da altro (un altro tag, un altro branch, un evento inatteso, un'esecuzione che Niko non ha avviato), **Reject**.

## Prova senza pubblicare
Actions → «Installer desktop» → Run workflow. L'avvio a mano fa **solo la prova**: CI, controlli, compilazione, firma e controllo della firma, e nessuna release. Installer firmato, `.sig` e `latest.json` restano come artifact dell'esecuzione per 7 giorni.
- Da `main` usa l'environment `firma-rilascio` e la chiave vera: la firma si controlla con la chiave pubblica di `src-tauri/tauri.conf.json`.
- Da qualunque altro branch l'esecuzione **si ferma nei controlli**, prima di compilazione e firma, con il messaggio «L'avvio a mano è previsto solo da main» nel riepilogo. Non chiede l'approvazione e non tocca nessun environment. Per provare una modifica al workflow prima del merge serve ricreare un environment di prova con una chiave di prova e riattivarlo in `scripts/release/checkReleaseRef.mjs`, con una PR.
- Da un tag non è previsto: se un'esecuzione a mano su un tag chiede l'approvazione, **Reject**.

## Cosa deve esserci su GitHub
Settings → Environments:
- **`firma-rilascio`**: approvazione obbligatoria di Niko, «Prevent self-review» spento, «Allow administrators to bypass configured protection rules» spento; tag `v*` e branch `main`. Secrets: `TAURI_SIGNING_PRIVATE_KEY` (contenuto del file della chiave privata) e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Nessun altro environment: quello di prova (`firma-prova`) è stato cancellato dopo la prova da `main` del 6/12/2026. Se ricompare (GitHub crea da solo un environment nominato da un job), va cancellato.

Settings → Rules → Rulesets: **`Tag di rilascio`**, attivo sui tag `v*`, con creazione, modifica e cancellazione riservate agli amministratori del repository.

Settings → Secrets and variables → Actions:
- **Variables**: `VITE_CREW_API_URL` (indirizzo del server su Cloudflare). Senza, la build si ferma apposta. Deve avere la stessa origine (schema, host e porta) dell'indirizzo del server in `src-tauri/capabilities/default.json`, altrimenti la compilazione dell'installer si ferma prima della firma. Cambiare l'indirizzo del server richiede quindi una PR su `default.json` **e** l'aggiornamento di questa variabile.
- **Secrets** a livello di repository: nessuno per la firma. La chiave sta solo nell'environment `firma-rilascio`.

## La chiave di firma
- La chiave privata e la sua password stanno nel gestore di password di Niko, fuori dal progetto e fuori da GitHub, e nell'environment `firma-rilascio`. Non entrano mai nel repository né nel contesto dell'agente.
- Per reinserirle o aggiornarle: environment `firma-rilascio` → il segreto → «Update», con il contenuto preso dal gestore di password.
- Se si perde, le app già installate non accettano più aggiornamenti e vanno reinstallate a mano.
- La chiave pubblica sta in `plugins.updater.pubkey` di `src-tauri/tauri.conf.json` e non cambia.
