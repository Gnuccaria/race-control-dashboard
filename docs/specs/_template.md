# Spec: <nome funzionalità>

★ = controllo specifico di questo progetto, da compilare sempre.

## Obiettivo
<Perché serve, in 2-3 righe. Quale problema risolve per chi.>

## Fuori ambito
<Cosa NON fa parte di questo lavoro. Fondamentale per evitare che
l'agente "migliori" cose non richieste.>

## User story
Come <ruolo: Organizzazione / Direttore Gara / Commissari Sportivi / pilota sul sito> voglio <azione> per <beneficio>.

## Criteri di accettazione
1. Dato ... Quando ... Allora ...
2. ...

## Casi limite ed errori
- Input vuoto / non valido: ...
- Servizio esterno non raggiungibile (Discord, siti delle fonti): ...
- Permessi insufficienti (ruolo mancante): ...

## Vincoli tecnici
- Usa <libreria/pattern esistente>
- Non modificare <modulo/API pubblica>
- Prestazioni: ...
- ★ Regole in `shared/`, ricontrollate dal server
- ★ Testi in 4 lingue (it, en, fr, de)
- ★ Schema del database: migrazione nuova? sì/no
- ★ Endpoint nuovi: ruolo richiesto e prefisso in `run_worker_first`
- ★ README da aggiornare: sì/no

## Impatto sul codice esistente
<File/moduli che probabilmente cambiano. Puoi farlo compilare all'agente.>

## Prova manuale (Niko)
<★ Cosa provare a mano in desktop:dev:local o site:dev:local.>

## Domande aperte
- ...
