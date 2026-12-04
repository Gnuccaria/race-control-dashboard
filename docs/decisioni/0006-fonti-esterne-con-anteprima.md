# 0006 · Fonti esterne di vetture e tracciati con anteprima

Stato: in vigore.

## Decisione
- Vetture dal catalogo ufficiale di GT7 e dal BoP di gt-engine; tracciati dal wiki fandom di Gran Turismo e dalle mappe di gt-engine.
- L'Organizzazione avvia «Aggiorna dati»: il server scarica le fonti, l'app mostra un'anteprima con gli abbinamenti fatti a mano, e solo dopo la conferma i dati si salvano.
- Le fonti scaricate restano in `app_settings`, così il ricalcolo dell'anteprima e il salvataggio riusano l'ultimo scaricamento (`server/src/sources/externalSource.ts`).

## Perché
- I siti esterni cambiano struttura senza preavviso e i nomi non coincidono sempre tra una fonte e l'altra: salvare alla cieca rischia di sporcare i dati delle gare.
- L'anteprima rende visibile cosa cambia prima che cambi; gli abbinamenti a mano coprono i nomi che le fonti scrivono in modo diverso.

## Alternative scartate
- Import da CSV di vetture e tracciati: usato all'inizio, poi tolto (resta solo per gli equipaggi).
- Aggiornamento automatico senza anteprima: un cambio di struttura di una fonte finirebbe direttamente nel database.

## Conseguenze
- Errori distinti per sito irraggiungibile (`unreachable`) e struttura cambiata (`changed`), con il nome della fonte.
- I siti delle fonti si leggono soltanto; in sviluppo locale si usano quelli veri.
