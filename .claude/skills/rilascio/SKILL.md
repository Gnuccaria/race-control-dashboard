---
name: rilascio
description: Rilascio di una nuova versione dell'app desktop e pubblicazione di server e sito, seguendo docs/rilascio.md. Solo su richiesta esplicita di Niko.
disable-model-invocation: true
argument-hint: <server | app <versione> | tutto>
---

# Rilascio

Richiesta: `$ARGUMENTS` (pubblicare server e sito, rilasciare l'app con la versione indicata, o tutto). Se non è chiaro, chiedi.

## 1. Blocco: correzione sulla chiave di firma
Prima di qualsiasi altra cosa:
1. `git fetch origin main`
2. `git grep -n "Correzione sulla chiave di firma" origin/main -- docs/plans/`
3. Procedi **solo se** c'è esattamente una riga trovata ed è spuntata (`- [x] Correzione sulla chiave di firma …`).
   In ogni altro caso (riga `[ ]`, nessuna riga, più righe, comando fallito) **rifiuta il rilascio e fermati**: di' a Niko che il piano risulta ancora aperto sulla correzione della chiave di firma e che il rilascio riparte quando la correzione è unita su `main` e la casella è spuntata.
   Non proporre modi per aggirare il blocco e non spuntare tu la casella.

## 2. Segui la procedura
Leggi `docs/rilascio.md` e seguilo passo per passo: è l'unica fonte della procedura, qui non è copiata. In particolare:
- «Prima di tutto»: si parte da `main` aggiornato, mai da un branch; nel container vuol dire `origin/main` dopo `git fetch origin main`, mai il `main` locale, che può essere vecchio; con `npm run check` verde e la CI verde su `main` (`gh api "repos/Gnuccaria/race-control-dashboard/actions/runs?branch=main&per_page=5"`).
- Server e sito: migrazioni online **prima** del deploy.
- App: versione con PR e merge di Niko, poi tag uguale alla versione con la `v`.

## 3. Un passo alla volta
- Prima di ogni comando che agisce online (migrazioni `--remote`, deploy, tag, push del tag) di' cosa stai per fare e aspetta la conferma di Niko: i permessi la chiedono comunque, ma Niko deve sapere prima cosa succede.
- Se un passo fallisce, fermati e riporta l'output: niente tentativi alternativi su dati o servizi online.
- Mai leggere, mostrare o chiedere segreti (`TAURI_SIGNING_PRIVATE_KEY`, `.env*`, `.dev.vars*`): se mancano su GitHub o su Cloudflare, li aggiunge Niko.

## 4. Riepilogo
Cosa è stato pubblicato (versione, tag, migrazioni applicate), link alla release o all'esecuzione di «Installer desktop», e cosa deve controllare Niko (app che si aggiorna, sito online).
