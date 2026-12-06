# 0007 · Aggiornamento automatico firmato dell'app

Stato: in vigore. Dove e quando si usa la chiave di firma lo precisa la [0008](0008-firma-separata-e-approvazione.md).

## Decisione
- L'installer per Windows lo compila e lo pubblica GitHub Actions (`.github/workflows/desktop-release.yml`) quando si pubblica un tag `vX.Y.Z` uguale alla versione.
- All'avvio l'app installata legge `latest.json` dall'ultima release di GitHub e, se c'è una versione nuova, la scarica e la installa da sola.
- Gli aggiornamenti sono firmati: l'app accetta solo quelli firmati con la chiave privata del progetto, la cui chiave pubblica è in `plugins.updater.pubkey` di `src-tauri/tauri.conf.json`.

## Perché
- Gli ufficiali devono avere tutti la stessa versione, in linea con il server, senza reinstallare a mano.
- Senza firma, chi riuscisse a sostituire il file della release distribuirebbe codice suo a tutti gli ufficiali.
- Compilare su GitHub evita di dipendere dal PC di chi rilascia.

## Alternative scartate
- Distribuzione manuale dell'installer: versioni diverse in giro e nessuna garanzia di provenienza.
- Certificato di firma di Windows: non adottato; SmartScreen avvisa al primo download, ma gli aggiornamenti automatici funzionano lo stesso.

## Conseguenze
- La chiave privata (`TAURI_SIGNING_PRIVATE_KEY` e password) non entra mai nel repository: sta nell'environment di firma su GitHub e nel gestore di password di Niko (0008). Se si perde, le app installate vanno reinstallate a mano.
- Procedura in `docs/rilascio.md`. Le azioni del workflow sono fissate all'hash del commit.
