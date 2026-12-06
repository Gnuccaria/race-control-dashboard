---
name: task
description: Esegue il prossimo task non spuntato del piano o della spec indicata, dai test alla PR verso main. Solo su richiesta di Niko.
disable-model-invocation: true
argument-hint: <percorso del piano o della spec, es. docs/plans/briefing.md>
---

# Prossimo task di un piano

Piano o spec indicati: `$ARGUMENTS`. Se mancano, chiedili e fermati.

Un task = un branch = una PR. Il metodo completo è in `docs/workflow-agentico.md`; le regole valide sempre sono in `CLAUDE.md`.

## 1. La PR precedente è unita?

1. Branch corrente: `git branch --show-current`.
2. PR di questo branch, anche chiuse:
   `gh api "repos/Gnuccaria/race-control-dashboard/pulls?head=Gnuccaria:<branch>&state=all"` (`gh pr` non funziona nelle sessioni cloud).
3. Secondo il risultato:
   - **PR aperta**: fermati e dillo a Niko (numero e link). Non si apre un secondo task finché la PR non è unita.
   - **PR unita**: `git fetch origin main`. Se il branch remoto non esiste più, `git checkout -B <branch> origin/main`. Se esiste ancora, crea un branch nuovo `claude/<argomento>-<AAAAMMGG>` da `origin/main`: i push forzati sono vietati.
   - **Nessuna PR**: `git fetch origin main`. Se il branch non ha commit propri, allinealo con `git merge --ff-only origin/main`. Se ne ha, fermati e chiedi a Niko.

## 2. Leggi spec e piano

Leggi il piano e la spec collegata (o il piano collegato alla spec). Prendi il **primo task `[ ]`**. Se non ce ne sono, dillo e fermati.

## 3. Riassumi il task

Riassumi il task in 2 righe: cosa cambia e come si verifica.

## 4. Esplora e proponi un piano

Leggi i file coinvolti. Per ricerche ampie usa il subagent `esploratore`, così i file non riempiono la conversazione.
Se il task tocca una rotta del server o lo schema del database, segui anche le skill `nuovo-endpoint` o `migrazione`.
Proponi un piano breve: file da toccare, test da scrivere, rischi. **Aspetta la conferma di Niko.**

## 5. Prima i test

Scrivi i test dai criteri di accettazione del task. Puoi delegarli al subagent `tester`; rileggi poi quello che ha scritto.
Eseguili e verifica che **falliscano per il motivo giusto**: un test che passa prima dell'implementazione non verifica nulla.
Fai un commit dei soli test.

## 6. Implementa

Implementa finché `npm run check` è verde, più la build se il task la tocca (`npm run site:build` per il sito).
Non modificare i test esistenti per farli passare: se un test sembra sbagliato, segnalalo.
Niente dipendenze nuove senza chiedere. Le modifiche fuori dall'ambito del task vanno annotate come suggerimenti, non fatte.

## 7. Revisione

1. `git fetch origin main`, poi chiedi al subagent `revisore` di rivedere `git diff origin/main...HEAD`, indicando la spec e il task. Mai `main` locale nei confronti: nel container può essere vecchio e il diff porterebbe dentro lavoro già unito.
2. Correggi i problemi **bloccanti** e **importanti**. Valuta i minori: correggili se sono nell'ambito, altrimenti annotali.
3. Rilancia `npm run check`, che deve essere di nuovo verde.
4. Tieni l'elenco di **tutti** i problemi trovati dal revisore, compresi quelli già corretti, per il riepilogo finale.

## 8. Spunta, commit, push e PR

1. Spunta il task nel piano (`[x]`), nello stesso commit dell'implementazione.
2. Commit piccoli, messaggi in italiano che dicano il perché, con le righe di attribuzione richieste dalla sessione.
3. `git push -u origin <branch>`.
4. Apri la PR con l'API (`gh pr` non funziona):
   `gh api repos/Gnuccaria/race-control-dashboard/pulls -f title=… -f head=<branch> -f base=main -F body=@<file>`.
   Se la PR del branch esiste già, aggiorna la descrizione con `gh api -X PATCH …/pulls/<numero> -F body=@<file>`.
   La descrizione va scritta in un file della cartella temporanea della sessione e passata con `-F body=@<file>`, mai in linea: le regole che vietano all'agente tag e release leggono il testo del comando, e una descrizione che parla di release o di tag le farebbe scattare.
   Titolo in italiano. Descrizione con queste sezioni:
   - **Cosa cambia**
   - **Come è verificato** (comandi eseguiti e risultato, test aggiunti)
   - **Cosa deve provare Niko** (passi in `desktop:dev:local` o `site:dev:local`; per una migrazione: `db:migrate:remote` prima del deploy)

**Task di sicurezza** (correzioni da advisory privati o problemi di sicurezza trovati durante il lavoro): il repository è pubblico.
Descrizione della PR, messaggi di commit e commenti nel codice restano **generici** (es. «rafforza il controllo dell'accesso alle proteste»): mai come si sfrutta il difetto, chi è esposto o da quando.
I dettagli restano nell'advisory privato e nella conversazione.

## 9. Riepilogo e stop

Riepiloga a Niko nella conversazione:
- file modificati e scelte non ovvie;
- link della PR e stato di `npm run check`;
- **tutti i problemi del revisore**, uno per riga: gravità, file e riga, cosa hai fatto (corretto, annotato, non condiviso e perché). I problemi di sicurezza si riportano **solo qui in chat**, mai nella PR, nei commit o nei documenti;
- dubbi aperti e suggerimenti fuori ambito.

Poi **fermati**. Mai il merge: la PR la unisce Niko.
