# Rilascio dell'app e pubblicazione del server

Si fa **solo su richiesta esplicita di Niko**. Tag, push di tag, migrazioni online e deploy chiedono sempre conferma.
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
2. Commit della versione, PR verso `main`, merge di Niko.
3. Da `main` aggiornato, tag uguale alla versione, con la `v` davanti: `git tag v1.1.0`, poi `git push origin v1.1.0`. Un tag diverso dalla versione produce una release sbagliata.
4. Il tag avvia `.github/workflows/desktop-release.yml` («Installer desktop»): prima esegue la CI completa sullo stesso commit (con `cargo test`); solo se è verde compila l'installer per Windows, lo firma e pubblica la release con `latest.json`. Le app installate si aggiornano al prossimo avvio. Se la CI fallisce non esce nulla: si corregge con una PR, e il tag si rifà dal nuovo commit di `main` (chiedendo conferma).

## Approvare la firma
Vale dal workflow con la firma separata (`docs/specs/firma-rilascio.md`): il job di firma parte solo dopo l'approvazione di Niko (Actions → l'esecuzione → «Review deployments»).

Prima di cliccare **Approve**, controllare nella pagina dell'esecuzione e nel suo riepilogo:
- **Rilascio:** evento `push` e ref uguale al tag `vX.Y.Z` appena creato, con la versione del rilascio; environment `firma-rilascio`.
- **Prova da `main`:** evento `workflow_dispatch` e ref `main`; environment `firma-rilascio`.

Se l'esecuzione parte da altro (un altro tag, un branch, un evento inatteso, un'esecuzione che Niko non ha avviato), **Reject**.

## Cosa deve esserci su GitHub
Settings → Secrets and variables → Actions:
- **Secrets**: `TAURI_SIGNING_PRIVATE_KEY` (chiave privata di firma degli aggiornamenti) e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- **Variables**: `VITE_CREW_API_URL` (indirizzo del server su Cloudflare). Senza, la build si ferma apposta.

La chiave privata non entra mai nel repository né nel contesto dell'agente. Se si perde, le app già installate non accettano più aggiornamenti e vanno reinstallate a mano. La chiave pubblica sta in `plugins.updater.pubkey` di `src-tauri/tauri.conf.json`.
