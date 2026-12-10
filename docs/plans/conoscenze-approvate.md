> **Superato da CLAUDE.md e docs/: non aggiornare questo file.** Archiviato nella Fase 4 (4/12/2026); ogni punto è stato portato nella destinazione indicata nella tabella qui sotto.

# Conoscenze approvate (da usare nella Fase 4)

Cose che si sapevano del progetto ma non erano scritte da nessuna parte. Niko le ha approvate il 2/12/2026, con la destinazione decisa per ognuna. La Fase 4 di `docs/plans/setup-workflow.md` le porta nei file indicati; dopo, questo file si può cancellare.

## Dove va ogni punto

Destinazioni effettive dopo la Fase 4: punti 1–8, 11, 13–15, 18–24 e 26 in `CLAUDE.md` (il 5 per intero, il 24 come regola sui test); 9, 10 e 12 in `docs/architettura.md` (con le note di `docs/decisioni/`); 16 e 17 in `docs/rilascio.md`, che userà la skill `/rilascio`; 25 chiuso nel backlog (script riusati nella Fase 3a); 27 nel backlog.

Tabella decisa il 2/12/2026:

| Destinazione | Punti |
| --- | --- |
| `CLAUDE.md` | 1–8 (in forma breve), 11, 13, 14, 15, 18–22, 26; una riga di riassunto per 9 e 10 |
| `CLAUDE.md`, sezione «Ambiente locale» | 23 |
| `docs/architettura.md` | dettaglio di 9 e 10 (con gli ID delle applicazioni Discord) |
| Skill `/nuovo-endpoint` | dettaglio del punto 5 |
| Skill `/rilascio` (`disable-model-invocation: true`) | 16 e 17 |
| Task della Fase 5 (test), non in `CLAUDE.md` | 24 |
| `docs/plans/backlog.md`, non in `CLAUDE.md` | 25 e 27 (già riportati lì) |

In `CLAUDE.md` la guida si cita a parole («il workflow da seguire è in docs/workflow-agentico.md»), senza import `@`.

## Convenzioni

1. **Lingua.** Rispondere sempre in italiano. Commenti in italiano; nomi di variabili, funzioni e costanti in inglese e parlanti.
2. **Testi in 4 lingue.** Ogni testo visibile va in italiano, inglese, francese e tedesco in `src/i18n/messages/` (`it.ts`, `en.ts`, `fr.ts`, `de.ts`). `it.ts` definisce il tipo `Messages`: le altre lingue non compilano se manca un testo. In francese si usa lo spazio fine insecabile prima di `? ! : ;` (la regola di eslint lo permette). **Eccezione: le etichette di sviluppo** (per ora «SERVER LOCALE» e «PRODUZIONE · dati reali», `src/app/ServerModeBadge/`): i testi in 4 lingue stanno nel componente e non nei cataloghi, perché il componente si carica solo con `import.meta.env.DEV` e così i testi non finiscono nell'installer.
3. **Regole in `shared/`.** Ogni regola (convalide, calcoli) sta in `shared/` e il server la ricontrolla sempre: l'app può essere manomessa, il server no.
4. **Migrazioni.** Ogni modifica allo schema del database ha una migrazione numerata nuova in `server/migrations/00NN_descrizione.sql`. Le migrazioni già applicate non si modificano mai.
5. **Endpoint nuovi** (dettaglio per la skill `/nuovo-endpoint`):
   - rotta in `server/src/app.ts`;
   - controllo del ruolo con `withAccess(checkMembership, ruolo, gestore)` (`server/src/auth/authorizeRequest.ts`) per l'app degli ufficiali, oppure `authorizeSiteMember` per i piloti sul sito;
   - un nuovo prefisso di percorso va aggiunto a `run_worker_first` in `server/wrangler.jsonc` (punto 19);
   - limite del corpo: `readJsonBody` accetta al massimo 2 KB, per corpi più grandi serve una costante `MAX_*_BODY_BYTES` (punto 20);
   - un nuovo codice d'errore va sia in `ERROR_KIND_BY_SERVER_CODE` (`src/services/serverApi.ts`) sia in `messages.serverErrors`, in 4 lingue;
   - test dell'API in `server/test/` (database SQLite in memoria, Discord simulato).
6. **README e verifiche.** Il README va aggiornato a ogni funzionalità. Non si dichiara che qualcosa funziona prima di aver fatto girare typecheck, lint, test e build.
7. **Struttura delle cartelle.**
   - funzionalità in `src/features/<nome>/{components,hooks,model,services}`;
   - parti generiche dell'app in `src/components` e `src/hooks`: `ServerQueryStatus`, `useSelectionDelete`, `SourceRefreshPanel`, `CatalogTable`, `MissingValue`;
   - controlli di base in `shared/valueRules.ts`: `fieldsOf`, `isPositiveInteger`, `normalizeSpaces`.
8. **Git e privacy.** Ogni sessione lavora sul proprio branch `claude/*`, creato da `main` aggiornato; `main` si aggiorna solo con una Pull Request che unisce Niko. Messaggi dei commit in italiano. L'email di Niko non va mai in richieste esterne. Regole git complete in `docs/plans/setup-workflow.md`, sezione «Come lavoriamo con git».

## Decisioni architetturali

9. **Componenti** (riassunto in `CLAUDE.md`, dettaglio in `docs/architettura.md`):
   - app desktop con Tauri 2 e React 19 (React Compiler, Vite 8);
   - sito pubblico dei risultati, servito dallo stesso Worker Cloudflare del server;
   - dati su Cloudflare D1 (SQLite), video delle proteste su R2 (cancellati dopo 30 giorni), traduzioni delle penalità con Workers AI.
10. **Accesso** (riassunto in `CLAUDE.md`, dettaglio in `docs/architettura.md`):
    - due applicazioni Discord, entrambe PKCE senza client secret: app desktop `1570595596836937748`, sito `1575983133726089216` (`DISCORD_APPLICATION_ID` e `DISCORD_SITE_APPLICATION_ID` in `server/wrangler.jsonc`);
    - il server accetta solo i token della propria applicazione, controllati con `/oauth2/@me`: un token del sito non vale per l'app e viceversa;
    - i ruoli si leggono con il bot «Michael Masi» (`DISCORD_BOT_TOKEN`, segreto di Wrangler);
    - nell'app desktop il token di rinnovo sta nel portachiavi del sistema.
11. **Ora italiana.** Date e orari di gare, qualifiche e proteste sono in ora italiana (`shared/raceSchedule.ts`). La sessione di una protesta (qualifiche o gara) si deduce dall'orario di invio.
12. **Fonti esterne di vetture e tracciati.** Vetture dal catalogo ufficiale di GT7 e dal BoP di gt-engine; tracciati dal wiki fandom di Gran Turismo e dalle mappe di gt-engine. Si scaricano, si mostra un'anteprima con gli abbinamenti fatti a mano, poi si salvano; le fonti scaricate restano in `app_settings`. (Punto approvato; destinazione naturale `docs/architettura.md`.)
13. **Penalità dei cambi pilota.** La calcola sempre il server (coefficiente 2,5, margine 2 s); quella mandata dall'app non conta.

## Comandi

14. **Test.** `npm test` parte in modalità watch: un agente deve usare `npm run test:run` o `npx vitest run`. I test del server si lanciano dalla cartella `server` e usano `node:sqlite` in memoria. I test di `shared/` girano solo con quelli del server, in Node (deciso nella Fase 2). **Per eseguire tutti i test usare `npm run test:all` o `npm run check`** (lint, `typecheck:all`, `test:all`): `npm run test:run` dalla radice non esegue più i test di `shared/`. **Ricerca nel codice**: usare lo strumento di ricerca o `rg`, non `grep -r`. `rg` salta i file esclusi da git (come `.env.production` e `server/.dev.vars`); `grep -r` li leggerebbe, e l'hook dei file segreti non lo ferma perché il comando non nomina quei file.
15. **Build dell'app.** Richiede `.env.production` con `VITE_CREW_API_URL`; senza, `vite.config.ts` si ferma apposta.
16. **Rilascio** (skill `/rilascio`):
    - versione in `package.json` e `package-lock.json`; `src-tauri/tauri.conf.json` la legge da `package.json`;
    - il tag `vX.Y.Z` deve essere uguale alla versione;
    - su GitHub servono i segreti `TAURI_SIGNING_PRIVATE_KEY` (+ password) e la variabile `VITE_CREW_API_URL`.
17. **Pubblicazione** (skill `/rilascio`): prima `npm run db:migrate:remote`, poi `npm run deploy`, dalla cartella `server`. Il predeploy ricostruisce il sito.

## Trappole note

18. **Due avvii in sviluppo** (dalla Fase 3a): `npm run desktop:dev:online` usa il server e il database online, cioè i dati veri (etichetta rossa «PRODUZIONE · dati reali»); `npm run desktop:dev:local` usa il server locale e il Discord di prova («SERVER LOCALE»). `npm run desktop:dev` da solo ricorda i due comandi ed esce.
19. Un nuovo prefisso di endpoint va aggiunto a `run_worker_first` in `server/wrangler.jsonc`, altrimenti risponde la pagina del sito.
20. `readJsonBody` accetta al massimo 2 KB: per corpi più grandi serve un limite apposito (`MAX_*_BODY_BYTES`).
21. Un server nuovo chiamato dall'app va aggiunto alla capability HTTP di Tauri (`src-tauri/capabilities/default.json`).
22. Per i server locali si usa `127.0.0.1`, non `localhost`: su Windows `localhost` può essere IPv6.
23. **Ambiente locale** (sezione di `CLAUDE.md`), sul PC Windows di Niko:
    - cargo fallisce con `CRYPT_E_NO_REVOCATION_CHECK` se manca `check-revoke = false` in `%USERPROFILE%\.cargo\config.toml`;
    - meglio tenere il progetto fuori da OneDrive.
24. **Test instabile** (task della Fase 5): «mostra l'errore del server vicino al pulsante» (`src/features/race-results/RaceResults.test.tsx`) a volte fallisce quando il computer è sotto carico. Risolto nella PR C della Fase 3a: sceglieva il campionato prima che le opzioni fossero arrivate. Regola per i test: aspettare il dato che serve (l'opzione, il valore caricato), non solo il controllo che lo conterrà.
25. **Avanzi da pulire** (backlog): gli script non usati in `scripts/` (riusarli o cancellarli si decide nella Fase 3a).
26. **Equipaggio di chi scrive dal sito.** Si riconosce solo dall'ID del ruolo Discord collegato nella scheda dell'equipaggio (unico per equipaggio); senza ruolo collegato non può mandare ticket né proteste.
27. **In attesa** (backlog): pubblicazione del sito (dominio, pubblicazione automatica); briefing pre-gara. Correzioni di sicurezza in sospeso: vedi gli advisory privati su GitHub.
