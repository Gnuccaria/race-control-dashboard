---
name: migrazione
description: Crea la migrazione successiva del database D1 (server/migrations/00NN_descrizione.sql), la applica al database locale e aggiorna i test. Da usare per ogni cambio di schema o di dati con SQL (tabelle, colonne, indici, vincoli, dati da spostare).
---

# Migrazione nuova del database

Le migrazioni esistenti **non si modificano mai** (quelle già su `main` le blocca un hook): ogni cambio, anche una correzione, è una migrazione nuova.

## 1. Numero successivo
1. `git fetch origin main`.
2. Guarda l'ultima migrazione sia sul branch sia su `origin/main` (mai il `main` locale, che nel container può essere vecchio):
   - `git ls-files server/migrations | sort | tail -1`
   - `git ls-tree --name-only origin/main server/migrations/ | sort | tail -1`
3. Usa il numero più alto + 1, a 4 cifre. Se `origin/main` ha numeri che il branch non ha, prima allinea il branch a `origin/main` (o fermati e chiedi): due migrazioni con lo stesso numero non si risolvono dopo.

## 2. Il file
1. Nome: `server/migrations/00NN_descrizione_in_inglese.sql` (minuscole e trattini bassi, come le altre).
2. Commento in testa, in italiano: cosa cambia e perché.
3. SQL compatibile con SQLite e D1:
   - `ALTER TABLE … ADD COLUMN` con un `DEFAULT` se la tabella ha già righe e la colonna è `NOT NULL`;
   - per cambiare una colonna o un vincolo: tabella nuova, copia dei dati, `DROP` della vecchia, `RENAME`, indici ricreati;
   - le chiavi esterne sono attive (`PRAGMA foreign_keys = ON` anche nei test): attenzione all'ordine di copia e cancellazione.
4. Se cambiano i dati esistenti, il SQL deve funzionare anche con le righe che ci sono già online (valori nulli, vecchi formati).

## 3. Applicarla in locale
`node scripts/prepareLocalServer.mjs`: applica le migrazioni non ancora applicate al D1 **locale** (`--local`, `server/wrangler.local.jsonc`, ID finto che su Cloudflare non esiste). Controlla che la nuova risulti ✅.
Mai `--remote` qui: la migrazione online si fa solo nel rilascio (`/rilascio`), con conferma.

## 4. Test
- I test del server applicano già tutte le migrazioni in ordine al database in memoria (`server/test/support/inMemorySqlDatabase.ts`): nessun passo da aggiungere.
- **Schema**: test dell'API che usano la colonna o il vincolo nuovo (salvataggio, lettura, rifiuto dei valori non validi).
- **Dati spostati o trasformati**: un test come `server/test/penaltyMigration.test.ts`: applica le migrazioni fino alla precedente, inserisce righe nel formato vecchio, applica la nuova, controlla il risultato.
- Se servono dati di esempio, aggiorna `server/scripts/seedLocalData.ts` (lo controlla `server/test/seedLocal.test.ts`).
- Un file: `cd server && npx vitest run test/<file>.test.ts`; poi `npm run check`.

## 5. Nella PR
Sotto «Cosa deve provare Niko» scrivi: «Migrazione `00NN_…`: va applicata online con `npm run db:migrate:remote` (cartella `server`) **prima** del deploy, vedi `docs/rilascio.md`».
