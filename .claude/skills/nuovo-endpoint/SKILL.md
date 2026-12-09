---
name: nuovo-endpoint
description: Checklist per aggiungere o modificare un endpoint del server Cloudflare (rotta in server/src/app.ts, ruolo richiesto, prefisso in run_worker_first, limite del corpo, codici d'errore in 4 lingue, catalogo delle rotte e test dell'API). Da usare ogni volta che si aggiunge, rinomina o cambia l'accesso di una rotta.
---

# Endpoint nuovo o modificato

Spunta ogni punto, o scrivi perché non serve. Prima leggi una rotta simile già esistente e copiane la forma.

## Server
1. **Rotta** in `server/src/app.ts`, con il gestore nella cartella della funzionalità (`server/src/<funzionalità>/…Handlers.ts`).
2. **Accesso**:
   - app degli ufficiali: `withAccess(checkMembership, ruolo, gestore)` (`server/src/auth/authorizeRequest.ts`), con il ruolo più ristretto che basta;
   - piloti sul sito: `authorizeSiteMember` (`server/src/siteAuth/siteDiscordAuth.ts`);
   - rotta pubblica solo se la spec lo dice esplicitamente.
3. **Prefisso nuovo** → aggiungilo a `assets.run_worker_first` in `server/wrangler.jsonc`, altrimenti su Cloudflare risponde la pagina del sito. Lo controlla `server/test/workerRoutes.test.ts`.
4. **Limite del corpo**: `readJsonBody` (`server/src/http/readJsonBody.ts`) accetta al massimo 2 KB. Per corpi più grandi usa o crea una costante `MAX_*_BODY_BYTES` (stesso file, o nel gestore come `MAX_PROTEST_BODY_BYTES`), dimensionata sul caso reale e non «grande per sicurezza». Oltre il limite il server risponde 413 `request-too-large` senza leggere il resto del corpo; con `.catch` sul corpo usa `readJsonBodyOrNull`, che non inghiotte il 413.
5. **Convalide e calcoli** in `shared/` (controlli di base in `shared/valueRules.ts`); il server li ricontrolla sempre, anche se l'app li fa già.
6. **Orari** in ora italiana con `shared/raceSchedule.ts`.
7. **Schema del database** cambiato → skill `migrazione`.

## Errori
8. **Codice d'errore nuovo**: il server lo restituisce come testo stabile (es. `duplicate-race-round`) e va aggiunto:
   - in `ERROR_KIND_BY_SERVER_CODE` di `src/services/serverApi.ts`, che lo collega a un tipo `ServerErrorKind` (nuovo o esistente);
   - in `messages.serverErrors` di `src/i18n/messages/it.ts`, `en.ts`, `fr.ts`, `de.ts` (in francese spazio fine insecabile prima di `? ! : ;`).
   Se lo usa anche il sito, controlla come il sito mostra gli errori in `site/src/`.

## Test (`server/test/`)
9. **Catalogo delle rotte**: aggiungi la rotta in `server/test/support/routeCatalog.ts`, in `PROTECTED_ROUTES` con il ruolo o in `PUBLIC_ROUTES`. Senza, `accessMatrix.test.ts` fallisce; il ruolo scritto lì è la matrice degli accessi, e cambiarlo si vede nella revisione.
10. **Test dell'API** nel file della funzionalità (es. `protestsApi.test.ts`), con SQLite in memoria e Discord simulato (`server/test/support/`):
    - caso riuscito, con il dato salvato o restituito;
    - ruolo sbagliato o utente non entrato;
    - corpo non valido (campi mancanti, tipi sbagliati) e corpo oltre il limite;
    - ogni codice d'errore nuovo.
11. Un test di un file: `cd server && npx vitest run test/<file>.test.ts`.

## App e sito
12. Chiamata nell'app in `src/services/serverApi.ts` (o nel servizio della funzionalità), con i tipi condivisi da `shared/` se ci sono.
13. **Server nuovo** (un dominio diverso) chiamato dall'app → aggiungilo alla capability HTTP di Tauri in `src-tauri/capabilities/default.json`.
14. **README** aggiornato se cambia qualcosa che l'utente vede.

## Prima di dire che è finito
15. `npm run check` verde.
