# 0005 · Orari in ora italiana

Stato: in vigore.

## Decisione
Date e orari di gare, qualifiche e proteste si scrivono e si mostrano in ora italiana (`Europe/Rome`, `shared/raceSchedule.ts`) per tutti, qualunque sia il fuso orario di chi usa app e sito. La sessione di una protesta (qualifiche o gara) si deduce dall'orario di invio rispetto alle finestre del campionato (`shared/protestTimingRules.ts`).

## Perché
- La lega organizza e comunica le gare in ora italiana: un orario convertito nel fuso di ciascuno creerebbe confusione tra piloti e ufficiali.
- Le finestre delle proteste devono essere le stesse per tutti; dedurre la sessione dall'orario evita che il pilota la scelga (e la sbagli).

## Alternative scartate
Non registrate al momento della decisione.

## Conseguenze
- I calcoli sugli orari passano sempre da `shared/raceSchedule.ts`, mai dal fuso del computer.
- I test girano con lo stesso motore `Intl` in Node, quindi il risultato non dipende dal fuso della macchina.
