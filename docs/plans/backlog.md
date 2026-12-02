# Backlog

Lavori decisi ma non ancora pianificati. Quando uno parte, diventa una spec in `docs/specs/` e un piano in `docs/plans/`.

## Ambiente e strumenti
- [ ] **Discord finto in locale (opzione B)** per test end-to-end automatici: piccolo server che risponde agli endpoint OAuth e dei membri usati dal codice, con l'indirizzo dell'API di Discord configurabile solo in sviluppo. Il codice di verifica resta quello vero.
- [ ] **Togliere il binding R2 remoto da `server/wrangler.jsonc`** (`race_control_protest_videos`, `remote: true`): nel codice non è usato (i video passano da `PROTEST_VIDEOS`). Prima controllare con `git log` perché è stato aggiunto: risulta già nel primo commit (`8872b07`, 16/11/2026), quindi probabilmente creato dalla dashboard di Cloudflare. Task separato, con verifica che upload e lettura dei video funzionino ancora online.
- [ ] **Worker di prova su Cloudflare**, con un suo database D1 e un suo bucket R2, per provare online senza toccare i dati veri.

## Avanzi da pulire (punto 25)
- [ ] Cartella locale `cap/` e script orfani in `scripts/`: previsti nella Fase 1 di `setup-workflow.md`.
- [ ] Branch remoti `claude/demo-ruoli-locale` e `claude/poc-cap-odata`: li cancella Niko a mano da GitHub.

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
