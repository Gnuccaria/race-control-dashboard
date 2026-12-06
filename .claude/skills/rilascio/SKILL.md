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
- App: tu prepari versione, PR e controlli, poi **ti fermi**. Il tag non lo crei e non lo pushi mai, nemmeno con la conferma di Niko: è vietato dai permessi e dall'hook, e non si cercano altre strade (decisione 0008).
  - Mostra a Niko i comandi da lanciare sul suo PC dopo il merge della PR della versione, con la versione già scritta: `git checkout main` e `git pull`, poi `git tag vX.Y.Z` e `git push origin vX.Y.Z`.
  - Quando Niko dice di aver pushato il tag, segui l'esecuzione di «Installer desktop» (`gh api "repos/Gnuccaria/race-control-dashboard/actions/runs?event=push&per_page=5"`) e, quando il job di firma aspetta l'approvazione, ricorda a Niko cosa controllare prima di «Approve» (sezione «Approvare la firma» di `docs/rilascio.md`): evento `push`, ref uguale al tag appena creato, versione del rilascio, environment `firma-rilascio`. Se qualcosa non torna, di' a Niko di cliccare **Reject**.
  - Approva o rifiuta solo Niko, dalla pagina dell'esecuzione: tu non approvi, non rifiuti e non rilanci mai un'esecuzione di «Installer desktop», con nessuno strumento.

## 3. Un passo alla volta
- Prima di ogni comando che agisce online (migrazioni `--remote`, deploy) di' cosa stai per fare e aspetta la conferma di Niko: i permessi la chiedono comunque, ma Niko deve sapere prima cosa succede.
- Se un passo fallisce, fermati e riporta l'output: niente tentativi alternativi su dati o servizi online.
- Mai leggere, mostrare o chiedere segreti (`TAURI_SIGNING_PRIVATE_KEY`, `.env*`, `.dev.vars*`): se mancano su GitHub o su Cloudflare, li aggiunge Niko.

## 4. Riepilogo
Cosa è stato pubblicato (versione, tag creato da Niko, migrazioni applicate), link alla release o all'esecuzione di «Installer desktop», e cosa deve controllare Niko (app che si aggiorna, sito online).
