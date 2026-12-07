# Piano: returnTo accetta solo indirizzi del sito

Spec: `docs/specs/return-to-sicuro.md`. Fase 9 di `docs/plans/setup-workflow.md`, seconda correzione.

Un task = un branch = una PR (skill `/task`). È un task di sicurezza: PR, commit e commenti restano generici (vedi `/task`, passo 8), es. «returnTo accetta solo indirizzi del sito».

## Task

- [x] **1 · Controllo di `returnTo` con `URL` e origine del sito**
  - Obiettivo: criteri 1–7 della spec. `completeSignIn` restituisce solo percorsi interni del sito, letti con `new URL(returnTo, location.origin)`; altrimenti `/`.
  - File:
    - `site/src/auth/siteAuthStore.ts`: in `completeSignIn` sostituire la condizione su `startsWith('/')` con la nuova funzione;
    - nuova funzione pura in `site/src/auth/` (es. `internalReturnPath(returnTo, siteOrigin)`): rifiuta testo vuoto, `\` e caratteri di controllo (U+0000–U+001F, U+007F), testo che non comincia con una sola `/`; poi `new URL(returnTo, siteOrigin)` dentro un `try`, accetta solo se `url.origin === siteOrigin` e restituisce `url.pathname + url.search + url.hash`; in ogni altro caso `/`;
    - `site/src/auth/siteAuthStore.test.ts`, tabella «pagina di ritorno» (`it.each` nel `describe('ritorno da Discord (completeSignIn)')`).
  - Test (tutti tramite `completeSignIn`, con l'accesso riuscito):
    - il caso oggi segnato «SOSPETTO» (`/\…`) va cambiato per decisione di Niko: atteso `/` invece del testo originale, commento «SOSPETTO» tolto. Deve **fallire** con il codice di oggi e passare dopo la correzione;
    - accettati: `/proteste/7?tab=video`, `/gare/3?giro=2`, `/gare/3?giro=2#giro-5` (percorso + query + `#…` invariati);
    - rifiutati con ritorno a `/`: `//esterno.example/x`, `/\esterno.example`, `\\esterno.example`, `https://esterno.example/x`, `http://esterno.example/x`, `javascript:alert(1)`, un percorso con tabulazione, uno con a capo (`\n`), uno con ritorno a capo (`\r`), uno con U+0000, uno con U+007F; restano i casi già presenti (percorso relativo, vuoto);
    - per un caso rifiutato, controllare anche che token e stato «entrato» ci siano (criterio 6), come nel test «codice e state giusti».
  - Fuori dal task: il valore predefinito di `returnTo` in `signInWithDiscord`, gli altri «SOSPETTO» del backlog.
  - Chiusura: spuntare in `docs/plans/setup-workflow.md`, Fase 9, la casella «Controllo di returnTo nella pagina di ritorno del sito (advisory privato)», nello stesso commit dell'implementazione.
  - Verifica: test della tabella prima rossi (almeno il caso `/\…` e i caratteri di controllo che oggi passano), poi verdi con `npx vitest run site/src/auth/siteAuthStore.test.ts`; `npm run check` verde; `npm run site:build` verde; prova manuale della spec in `site:dev:local`.
  - Dipende da: niente.
