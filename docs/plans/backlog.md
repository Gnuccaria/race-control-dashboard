# Backlog

Lavori decisi ma non ancora pianificati. Quando uno parte, diventa una spec in `docs/specs/` e un piano in `docs/plans/`.

## Ambiente e strumenti
- [ ] **Discord finto in locale (opzione B)** per test end-to-end automatici: piccolo server che risponde agli endpoint OAuth e dei membri usati dal codice, con l'indirizzo dell'API di Discord configurabile solo in sviluppo. Il codice di verifica resta quello vero.
- [ ] **Togliere il binding R2 remoto da `server/wrangler.jsonc`** (`race_control_protest_videos`, `remote: true`): nel codice non è usato (i video passano da `PROTEST_VIDEOS`). Prima controllare con `git log` perché è stato aggiunto: risulta già nel primo commit (`8872b07`, 16/11/2026), quindi probabilmente creato dalla dashboard di Cloudflare. Task separato, con verifica che upload e lettura dei video funzionino ancora online.
- [ ] **Worker di prova su Cloudflare**, con un suo database D1 e un suo bucket R2, per provare online senza toccare i dati veri.

## Test
- [ ] **Test lenti di RaceResults e Championships** (dalla Fase 5): `src/features/race-results/RaceResults.test.tsx` › «propone solo gli equipaggi del campionato, segnala i doppioni e salva» (7–8,5 s senza carico, oltre i 15 s con la CPU satura: 1 volta su 15 giri) e `src/features/championships/Championships.test.tsx` › «nome, durate con lo stint (fino a tre)…» (9,1 s). Accorciarli o dividerli, non alzare il timeout.
- [ ] **Accesso al sito, comportamenti sospetti** (dalla Fase 5, PR 2; fotografati in `site/src/auth/siteAuthStore.test.ts`, segnati «SOSPETTO»):
  - [ ] Rinnovi in parallelo: due richieste insieme con il token in scadenza (`getFreshSiteAccessToken`) fanno due rinnovi con lo stesso token di rinnovo. Se Discord invalida il token di rinnovo usato, il secondo può tornare `invalid-grant` e far uscire il pilota. Da valutare: un solo rinnovo in corso condiviso.
  - [ ] Rinnovo non disponibile durante l'uso (Discord o server giù per un momento): lo stato diventa «uscito» con l'errore, i token restano e non si riprova fino alla riapertura della pagina (all'apertura invece il profilo si riprova tre volte).
  - [ ] Archiviazione del browser non disponibile: si risulta entrati, ma `getFreshSiteAccessToken` restituisce `null`, quindi ticket e proteste non partono. Il commento in `writeStorage` dice che «l'accesso dura finché la pagina è aperta»: vale per lo stato, non per le richieste.
  - [ ] Pagina di ritorno: `/\evil.example` passa il controllo (`startsWith('/')` e non `//`), ma i browser leggono `\` come `/`. Rischio basso: `returnTo` lo scrive il sito stesso in `sessionStorage` e `navigate` di React Router resta nel sito; da chiudere comunque (es. confronto dell'origine con `new URL`).
  - Minori, da sapere: `invalid-request` sul profilo viene riprovato tre volte; token salvati illeggibili restano in `localStorage` (si risulta usciti).
- [ ] **Test del controllo «si apre solo l'indirizzo di Discord»** (dalla Fase 5, PR 3): oggi il controllo del prefisso `https://discord.com/oauth2/authorize?` sta dentro il comando Tauri `authorize_in_browser`, che richiede una finestra, e non si prova senza rifattorizzare. Spostarlo in una funzione a sé e provarla con `cargo test`.

## Avanzi da pulire (punto 25)
- [x] Script non usati in `scripts/` (`prepareLocalServer.mjs`, `ensureSiteBuild.mjs`, `startOnlineApp.mjs`): riusati nella Fase 3a (`server:dev`, `seed:local`, `desktop:dev:online`), nessuno da cancellare.

## In attesa (punto 27)
- [ ] **Pubblicazione del sito**: dominio personalizzato e pubblicazione automatica a ogni merge su `main`.
- [ ] **Briefing pre-gara**: domande aperte su lingua, litri o percentuale, durata delle qualifiche (anche con lo shootout), tabella del meteo, dati per tracciato.
- [ ] **Sicurezza, punti 3–10 dell'analisi**:
  - [ ] 3: chiave di firma degli aggiornamenti esposta alla build (azioni non fissate all'hash, chiave in tutto il passo)
  - [ ] 4: equipaggio riconosciuto dal nome del ruolo «#N …»
  - [ ] 5: nessun limite di frequenza: si può far bloccare il Worker da Discord con token inventati
  - [ ] 6: referto PDF pubblico rigenerato a ogni richiesta
  - [ ] 7: corpo delle richieste letto tutto prima del controllo della dimensione
  - [ ] 8: capability HTTP dell'app su `*.workers.dev`; sito senza CSP e senza `nosniff`
  - [ ] 9: accesso che resta qualche minuto dopo aver tolto un ruolo (da sapere, non da correggere)
  - [ ] 10: penalità e reprimende solo con il ruolo Organizzazione: da verificare con la lega
