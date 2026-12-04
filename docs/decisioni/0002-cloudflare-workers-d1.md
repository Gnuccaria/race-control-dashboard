# 0002 · Server su Cloudflare Workers con D1

Stato: in vigore.

## Decisione
Il server è un Worker Cloudflare (`race-control-api`) con i dati su D1 (SQLite), i video delle proteste su R2 e le traduzioni delle penalità con Workers AI. Lo stesso Worker serve anche i file del sito pubblico.

## Perché
- Sito e API hanno lo stesso indirizzo: niente CORS per il sito e un solo deploy (`npm run deploy` ricostruisce anche il sito).
- D1 è SQLite: nei test il database è un SQLite in memoria (`node:sqlite`) con lo stesso SQL, e in locale wrangler simula D1 ed R2.
- Database, archivio dei file e modello di traduzione sono servizi della stessa piattaforma, collegati con i binding di `server/wrangler.jsonc`, senza credenziali da gestire nel codice.

## Alternative scartate
Non registrate al momento della decisione.

## Conseguenze
- Ogni prefisso di API va in `run_worker_first`, altrimenti risponde la pagina del sito.
- Lo schema si cambia solo con migrazioni nuove in `server/migrations/`, applicate online con `npm run db:migrate:remote` prima del deploy.
- In locale niente Workers AI (traduzioni vuote) ed R2 simulato: vedi `docs/architettura.md`, sezione «Ambienti».
