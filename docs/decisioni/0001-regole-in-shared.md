# 0001 · Regole in `shared/`, ricontrollate dal server

Stato: in vigore.

## Decisione
Ogni regola del dominio (convalide dei dati, calcoli come penalità, orari, finestre delle proteste) sta in `shared/` ed è importata da app, sito e server. Il server la ricontrolla sempre su ciò che riceve, anche se l'app l'ha già applicata.

## Perché
- L'app desktop e il sito girano sui computer degli utenti e possono essere manomessi: solo il server è affidabile.
- Una regola scritta una volta sola non può divergere tra interfaccia e server; l'interfaccia la usa per dare subito l'errore all'utente.
- Esempio: la penalità dei cambi pilota (coefficiente 2,5, margine 2 s) la calcola sempre il server; quella mandata dall'app non conta.

## Alternative scartate
- Convalide solo nell'app: chi modifica l'app o chiama l'API direttamente salterebbe i controlli.
- Regole duplicate in app e server: due copie da tenere allineate a mano.

## Conseguenze
- Il codice di `shared/` non usa DOM né API del browser o di Node specifiche: deve girare ovunque.
- I test di `shared/` girano con quelli del server, in Node (deciso nella Fase 2 del piano di adozione).
