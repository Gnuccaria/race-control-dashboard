# Guida all'orchestrazione di AI agentiche per lo sviluppo software

*Niko · 30 novembre 2026. Trascrizione in Markdown del PDF originale.*

## Introduzione: da programmatore a orchestratore

Orchestrare agenti AI significa smettere di scrivere ogni riga a mano e diventare chi **definisce il problema, divide il lavoro, guida l'esecuzione e verifica il risultato**. L'agente (Claude Code) scrive, esegue comandi, legge errori e corregge; tu decidi cosa va costruito e se è fatto bene.

La qualità del risultato dipende quasi tutta da tre cose che controlli tu: il **contesto** che dai all'agente, la **dimensione** dei compiti che gli affidi e la **verifica** automatica che gli permette di capire da solo se ha sbagliato.

### Cosa cambia nel tuo ruolo

| Prima (programmatore) | Ora (orchestratore) |
| --- | --- |
| Scrivi il codice | Scrivi specifiche e criteri di accettazione |
| Tieni l'architettura in testa | La metti per iscritto (CLAUDE.md, docs) perché l'agente la legga |
| Fai debug riga per riga | Dai all'agente i mezzi per verificarsi (test, lint, log) |
| Revisioni il codice dei colleghi | Revisioni ogni diff dell'agente, con la stessa severità |
| Un compito alla volta | Più sessioni o subagent in parallelo su compiti indipendenti |

### Il ciclo di lavoro

Ogni funzionalità passa per lo stesso ciclo:

1. **Preparare il progetto** (una volta, poi manutenzione): CLAUDE.md, comandi, permessi.
2. **Requisiti**: trasformi una richiesta vaga in una specifica con criteri verificabili.
3. **Scomposizione**: dividi la specifica in task piccoli, ognuno chiudibile con un test verde.
4. **Esecuzione**: per ogni task, prompt mirato → piano → implementazione.
5. **Verifica**: leggi il diff, fai girare test e lint, fai revisionare da un secondo agente.
6. **Integrazione**: commit, PR, aggiornamento di CLAUDE.md con ciò che hai imparato.

Se la verifica fallisce si torna all'esecuzione (o alla specifica, se il problema era a monte). Il ciclo è corto apposta: meglio dieci giri da 15 minuti che uno da tre ore.

```
Fase 0 · Preparare il progetto: CLAUDE.md, comandi, test, permessi
        │
        ▼
1 · Requisiti ──► 2 · Scomposizione ──► 3 · Esecuzione ◄──┐ fallisce
(spec + criteri)  (task piccoli)        (prompt, piano,   │
      ▲                                  codice)          │
      │ prossima funzionalità               │ a fine task │
      │                                     ▼             │
5 · Integrazione ◄──────── verde ──── 4 · Verifica ───────┘
(commit, PR, CLAUDE.md)               (test, diff, revisione)
```

La verifica è il punto di controllo: se fallisce si torna all'esecuzione, se è verde si integra e si passa alla funzionalità successiva.

### Tre principi da tenere sempre a mente

- **L'agente non sa ciò che non gli dici.** Non conosce le tue convenzioni, i vincoli di business o le decisioni prese a voce. Se non è scritto, lo inventerà.
- **Senza un modo per verificarsi, l'agente tira a indovinare.** Un test che può far girare vale più di dieci righe di istruzioni.
- **Tu resti responsabile del codice.** "L'ha scritto l'AI" non è una scusa: non fare merge di ciò che non hai capito.

## Fase 0 – Preparare il progetto

Un agente lavora bene solo quanto il contesto in cui lo metti. Prima di chiedere funzionalità, investi un'ora per rendere il progetto **leggibile dall'agente**: è il lavoro con il miglior ritorno di tutta la guida.

### 1. Il file CLAUDE.md

CLAUDE.md viene caricato automaticamente all'inizio di ogni sessione ed è sempre presente nel contesto. È il posto per ciò che l'agente deve **sempre** sapere: comandi, convenzioni, struttura, divieti. Puoi generarne una prima bozza con `/init` e poi rifinirla a mano.

Regole pratiche:

- **Tienilo sotto le 200 righe** (è il consiglio della documentazione ufficiale). Il materiale di riferimento lungo va in skill o in file `.claude/rules/`, che si caricano solo quando servono.
- **Scrivi istruzioni, non prosa.** "Usa pnpm, non npm" funziona; un paragrafo sulla storia del progetto no.
- **Aggiornalo ogni volta che l'agente sbaglia due volte la stessa cosa.** Un errore ricorrente è una modifica a CLAUDE.md, non una correzione in chat.
- **Ricorda che è una richiesta, non una garanzia.** Ciò che deve succedere *sempre* (es. "non toccare mai `.env`") va imposto con un hook (vedi Strumenti avanzati).

Modello di partenza da adattare:

```markdown
# Progetto: <nome>
<Una riga: cosa fa e per chi.>

## Stack
- Backend: <es. Python 3.12, FastAPI, PostgreSQL>
- Frontend: <es. React 19, TypeScript, Vite>

## Comandi
- Installare: `<comando>`
- Avviare in locale: `<comando>`
- Test (tutti): `<comando>`
- Test (un file): `<comando> path/al/test`
- Lint + type check: `<comando>`

## Struttura
- `src/api/` – endpoint HTTP, nessuna logica di business
- `src/domain/` – logica di business, senza dipendenze dal framework
- `src/infra/` – database, servizi esterni
- `tests/` – specchia la struttura di `src/`

## Convenzioni
- Nomi di variabili e funzioni in inglese, commenti in italiano
- Ogni nuova funzione pubblica ha almeno un test
- Errori: usa le eccezioni in `src/domain/errors.py`, mai `Exception` generica

## Regole di lavoro
- Prima di modificare codice, leggi i file coinvolti e proponi un piano
- Dopo ogni modifica, esegui test e lint e correggi gli errori
- Non aggiungere dipendenze senza chiedere
- Non modificare i test esistenti per farli passare: segnala il problema

## Da non fare
- Non toccare `migrations/` a mano
- Non fare commit direttamente su `main`
```

### 2. Comandi che l'agente può eseguire

L'agente deve poter **installare, avviare, testare e fare lint con un solo comando ciascuno**, senza intervento umano. Se oggi per far girare i test servono cinque passaggi manuali, crea uno script (`make test`, `npm run check`, `./scripts/test.sh`). È questo che trasforma l'agente da "scrittore di codice" a "sviluppatore che si autocorregge".

Verifica minima:

- [ ] I test partono con un comando e finiscono in pochi minuti
- [ ] Esiste un comando che esegue lint, formattazione e type checking
- [ ] L'app si avvia in locale senza segreti di produzione (usa un `.env.example`)
- [ ] Gli errori dei comandi sono leggibili (niente output di migliaia di righe)

### 3. Git come rete di sicurezza

- Lavora **sempre su un branch**, mai su `main`.
- Fai **commit piccoli e frequenti**: ogni task completato e verificato = un commit. Se l'agente fa un disastro, torni indietro in un secondo.
- Per lavorare su più task in parallelo usa **git worktree**: ogni sessione di Claude Code lavora in una cartella separata sullo stesso repository, senza pestarsi i piedi.

### 4. Permessi

Claude Code chiede conferma prima di azioni potenzialmente pericolose. All'inizio lascia le conferme attive e **leggi cosa approvi**. Man mano che ti fidi, autorizza in modo permanente i comandi sicuri e ripetitivi (test, lint, lettura file) nelle impostazioni del progetto, e tieni le conferme per ciò che è irreversibile (push, cancellazioni, migrazioni, chiamate a servizi esterni).

### 5. Documentazione di supporto

Oltre a CLAUDE.md, tieni nel repo una cartella `docs/` con documenti brevi che l'agente può leggere quando servono:

- `docs/architettura.md` – componenti principali e come comunicano
- `docs/decisioni/` – una nota per ogni decisione importante (cosa, perché, alternative scartate)
- `docs/specs/` – le specifiche delle funzionalità (vedi Fase 1)

In CLAUDE.md basta una riga: "Per l'architettura leggi `docs/architettura.md`".

## Fase 1 – Dai requisiti alla specifica

La maggior parte dei fallimenti con gli agenti nasce qui: una richiesta vaga produce codice che "funziona" ma non fa ciò che volevi. **Una specifica scritta, con criteri di accettazione verificabili, è il contratto tra te e l'agente.**

### Requisito vago vs specifica

| Richiesta vaga | Specifica utilizzabile |
| --- | --- |
| "Aggiungi il login" | Login con email e password; sessione di 7 giorni; dopo 5 tentativi falliti blocco di 15 minuti; messaggio d'errore generico (non dire se l'email esiste) |
| "Rendi la ricerca più veloce" | La ricerca prodotti deve rispondere in meno di 300 ms con 100.000 prodotti; misurato con lo script `bench/search.py` |
| "Esporta i dati" | Bottone "Esporta CSV" nella pagina Ordini; esporta i filtri attivi; colonne: data, cliente, totale, stato; max 50.000 righe |

### Usa l'agente per scrivere la specifica (non il codice)

Non devi scrivere la specifica da solo. Fatti **intervistare** dall'agente: è uno degli usi più efficaci e sottovalutati.

```
Voglio aggiungere <funzionalità>. Prima di scrivere codice, intervistami
per costruire una specifica completa. Fammi domande una alla volta su:
utenti coinvolti, casi d'uso, casi limite, errori, vincoli tecnici,
impatto sul codice esistente. Leggi il codice rilevante per fare domande
pertinenti. Alla fine scrivi la specifica in docs/specs/<nome>.md
seguendo il template in docs/specs/_template.md. Non implementare nulla.
```

### I criteri di accettazione sono la parte più importante

Un buon criterio è **osservabile e verificabile da un test**. Il formato Dato / Quando / Allora (Given / When / Then) funziona molto bene perché si traduce quasi direttamente in test automatici:

```
Dato un utente registrato con 4 tentativi falliti
Quando inserisce di nuovo una password errata
Allora l'account viene bloccato per 15 minuti
E riceve il messaggio "Credenziali non valide o account temporaneamente bloccato"
```

Evita criteri come "deve essere intuitivo" o "codice pulito": l'agente non li può verificare e tu non li puoi controllare in modo oggettivo.

### Template di specifica

Salvalo come `docs/specs/_template.md` e riusalo per ogni funzionalità:

```markdown
# Spec: <nome funzionalità>

## Obiettivo
<Perché serve, in 2-3 righe. Quale problema risolve per chi.>

## Fuori ambito
<Cosa NON fa parte di questo lavoro. Fondamentale per evitare che
l'agente "migliori" cose non richieste.>

## User story
Come <ruolo> voglio <azione> per <beneficio>.

## Criteri di accettazione
1. Dato ... Quando ... Allora ...
2. ...

## Casi limite ed errori
- Input vuoto / non valido: ...
- Servizio esterno non raggiungibile: ...
- Permessi insufficienti: ...

## Vincoli tecnici
- Usa <libreria/pattern esistente>
- Non modificare <modulo/API pubblica>
- Prestazioni: ...

## Impatto sul codice esistente
<File/moduli che probabilmente cambiano. Puoi farlo compilare all'agente.>

## Domande aperte
- ...
```

### Due regole che ti salvano tempo

- **"Fuori ambito" è obbligatorio.** Gli agenti tendono a fare di più del richiesto (refactoring, "miglioramenti", nuove astrazioni). Dirlo esplicitamente riduce drasticamente i diff inutili.
- **Rileggi la specifica prima di procedere.** Cinque minuti qui risparmiano ore dopo. Se una risposta dell'agente nella specifica ti sorprende, è il momento giusto per discuterne.

## Fase 2 – Scomporre il lavoro

La regola d'oro: **ogni task deve essere abbastanza piccolo da poter leggere e capire tutto il diff in 10-15 minuti, e deve chiudersi con un controllo automatico verde.** Task enormi producono diff enormi che nessuno rivede davvero.

### Come capire se un task è della dimensione giusta

| Segnale | Troppo grande | Giusto |
| --- | --- | --- |
| File toccati | 15+ file in più aree | 1-5 file correlati |
| Descrizione | "Implementa il modulo pagamenti" | "Aggiungi il modello `Payment` e la migrazione, con test" |
| Verifica | "Controlla che funzioni tutto" | "I test in `tests/payments/test_model.py` passano" |
| Diff | Migliaia di righe | Qualche centinaio di righe al massimo |
| Se va male | Butti mezza giornata | Fai `git reset` e riprovi |

### Strategie di scomposizione

1. **Per strati verticali (consigliata).** Ogni task porta una fetta di funzionalità funzionante dall'inizio alla fine (dato → logica → API → UI), anche minima. Hai sempre qualcosa che gira e puoi provare.
2. **Prima le fondamenta.** Modelli dati e interfacce prima, poi la logica che li usa, poi l'esposizione (API/UI). Utile quando più task dipendono dalle stesse strutture.
3. **Prima il rischio.** Se c'è una parte incerta (un'integrazione esterna, un algoritmo nuovo), fai prima un piccolo prototipo per verificarne la fattibilità, poi buttalo o consolidalo.
4. **Refactoring separato.** Se serve ristrutturare codice esistente, fallo in un task a sé, *senza cambiare comportamento*, prima di aggiungere la funzionalità. Mai mescolare refactoring e nuove funzionalità nello stesso diff.

### Fatti aiutare dall'agente a fare il piano

```
Leggi docs/specs/<nome>.md e il codice coinvolto. Proponi un piano di
implementazione diviso in task piccoli e indipendentemente verificabili.
Per ogni task indica:
- obiettivo in una riga
- file che prevedi di toccare
- come si verifica (quale test o comando)
- dipendenze da altri task
Ordina i task in modo che dopo ognuno il progetto compili e i test
passino. Salva il piano in docs/plans/<nome>.md come checklist.
Non scrivere codice.
```

Rivedi il piano con occhio critico: è qui che correggi le scelte architetturali sbagliate, quando costa ancora zero. Il piano salvato su file diventa anche la **memoria tra sessioni**: in una nuova sessione basta dire "Leggi `docs/plans/<nome>.md` e procedi con il prossimo task non spuntato".

### Parallelismo: quando e come

Più agenti in parallelo moltiplicano la velocità solo se i task sono **davvero indipendenti** (file diversi, nessuna dipendenza). Altrimenti moltiplicano i conflitti.

- **Subagent**: lavoratori con un contesto isolato che restituiscono solo un riassunto alla sessione principale. Ideali per ricerche nel codice, revisioni, analisi che leggono molti file e che non vuoi ti riempiano il contesto.
- **Più sessioni con git worktree**: ogni sessione su un branch e una cartella propria, per implementare task indipendenti in parallelo. Le unisci poi tramite PR.
- **Workflow dinamici / agent team**: le versioni più recenti di Claude Code permettono di coordinare molti subagent da uno script o di far comunicare sessioni diverse. Utili per audit o migrazioni su larga scala; non servono all'inizio.

Consiglio pratico: **parti con una sola sessione**. Passa al parallelo quando il ciclo singolo (spec → piano → task → verifica) ti viene naturale e il collo di bottiglia diventa l'attesa, non la revisione. Ricorda che la tua capacità di revisione non scala: tre agenti in parallelo producono tre diff da rivedere.

## Fase 3 – Prompting per l'esecuzione

Un buon prompt per un agente non è una frase brillante: è un **brief di lavoro** come quello che daresti a un collega bravo ma appena arrivato. Contiene cosa fare, dove, entro quali limiti e come capire che ha finito.

### Anatomia di un buon prompt

| Elemento | Domanda a cui risponde | Esempio |
| --- | --- | --- |
| Obiettivo | Cosa voglio ottenere? | "Aggiungi il blocco account dopo 5 login falliti" |
| Contesto | Dove guardare, cosa esiste già? | "La logica di login è in `src/auth/service.py`; segui il pattern di `rate_limit.py`" |
| Riferimenti | Quali documenti seguire? | "Criteri in `docs/specs/login-lock.md`, task 3 del piano" |
| Vincoli | Cosa non deve fare? | "Non cambiare la firma di `login()`, nessuna nuova dipendenza" |
| Verifica | Come sa di aver finito? | "Scrivi i test per i criteri 1-4, esegui `make test` e `make lint` finché passano" |
| Output | Cosa deve restituirmi? | "Alla fine riassumi i file modificati e le scelte non ovvie" |

### Esempio: prompt debole vs prompt forte

Debole:

```
sistema il bug del login
```

Forte:

```
Gli utenti con email in maiuscolo non riescono a fare login (es.
"Mario@Example.com" registrato, login con "mario@example.com" fallisce).

1. Scrivi prima un test in tests/auth/test_login.py che riproduce il bug
   e verifica che fallisca.
2. Trova la causa in src/auth/ e correggila alla radice (normalizzazione
   dell'email), non con un workaround nel controller.
3. Esegui l'intera suite di test e il lint.

Non modificare altri test. Se pensi serva una migrazione per normalizzare
le email già salvate, fermati e chiedimelo invece di farla.
```

### Il ciclo Esplora → Pianifica → Implementa → Verifica

Per qualsiasi task non banale, non chiedere subito il codice:

1. **Esplora.** "Leggi i file X e Y e spiegami come funziona Z. Non scrivere codice."
2. **Pianifica.** "Proponi un piano per il task. Elenca i file da toccare e i rischi." Usa la **plan mode** di Claude Code (si attiva con Shift+Tab): l'agente può leggere e ragionare ma non modificare file finché non approvi.
3. **Implementa.** Approvato il piano: "Procedi. Dopo ogni passo esegui i test."
4. **Verifica.** "Mostrami il riepilogo delle modifiche ed esegui la suite completa." Poi la tua revisione (Fase 4).

Per i task davvero piccoli e chiari (rinominare, correggere un typo, un test in più) puoi saltare dritto all'implementazione.

### Gestire il contesto

Il contesto (la "memoria di lavoro" della sessione) è limitato, e più si riempie di roba irrilevante, peggio l'agente lavora.

- **Una sessione per task.** Finito e committato un task, usa `/clear` e riparti pulito. I dettagli che servono sono in CLAUDE.md, nella spec e nel piano.
- **`/compact`** riassume la conversazione quando è lunga ma vuoi continuare sullo stesso filone.
- **Riferisci i file con `@`** (es. `@src/auth/service.py`) invece di incollarne il contenuto.
- **Delega le ricerche ai subagent** ("usa un subagent per trovare tutti i punti dove si chiama `send_email`"): il risultato torna come riassunto, senza riempire il contesto principale.
- **Se l'agente gira in tondo** (stesso errore corretto tre volte, soluzioni sempre più contorte) è quasi sempre un problema di contesto: interrompi (Esc), fai `/clear` e riparti con un prompt migliore che includa ciò che hai imparato.

### Frasi utili da tenere a portata di mano

- "Prima di scrivere codice, fammi domande su ciò che non è chiaro."
- "Se trovi qualcosa che contraddice la specifica, fermati e chiedi."
- "Cerca nel codice un esempio esistente simile e segui lo stesso stile."
- "Non fare modifiche fuori dall'ambito di questo task; annotale in fondo come suggerimenti."
- "Fai la modifica più piccola possibile che soddisfa i criteri."
- "Spiegami il perché di questa scelta e quali alternative hai scartato."
- "Pensa con attenzione prima di rispondere" (per problemi complessi: chiedere esplicitamente di ragionare a fondo migliora i risultati su architettura e debug difficili).

## Fase 4 – Verificare il codice

Il codice generato da un agente è spesso **plausibile e sbagliato in modi sottili**: compila, sembra ordinato, ma ignora un caso limite o reinventa qualcosa che esisteva già. La verifica si fa su tre livelli, dal più economico al più costoso.

### Livello 1 – Controlli automatici (sempre, senza eccezioni)

Prima ancora di guardare il codice: test verdi, lint pulito, type check senza errori, build che passa. Se uno di questi fallisce, il task non è finito e non serve la tua revisione: rimandalo all'agente con l'output dell'errore. Meglio ancora, automatizza questi controlli con un hook (vedi Strumenti avanzati) così l'agente li riceve da solo a ogni modifica.

### Livello 2 – La tua revisione del diff

Leggi **il diff**, non i file interi (`git diff`, o la vista diff del tuo editor). Usa questa checklist:

- [ ] **Fa ciò che chiede la specifica?** Ripercorri i criteri di accettazione uno per uno.
- [ ] **Fa solo quello?** Nessuna modifica fuori ambito, nessun file toccato senza motivo.
- [ ] **Riusa ciò che esiste?** Niente funzioni duplicate o nuove utility che replicano quelle già presenti.
- [ ] **Casi limite ed errori**: input vuoti, null, liste vuote, timeout, permessi mancanti.
- [ ] **Errori non inghiottiti**: niente `try/except` vuoti o `catch` che nascondono problemi.
- [ ] **Sicurezza**: input validato, query parametrizzate, nessun segreto nel codice, nessun dato sensibile nei log.
- [ ] **Test significativi**: verificano il comportamento, non l'implementazione; falliscono se togli la correzione.
- [ ] **Dipendenze**: nessuna libreria nuova non approvata.
- [ ] **La capisci?** Se non sapresti spiegarla a un collega, chiedi all'agente di spiegartela o di semplificarla.

### Segnali di allarme tipici del codice generato

| Segnale | Cosa può nascondere | Cosa fare |
| --- | --- | --- |
| Test modificati o cancellati | L'agente ha "sistemato" il test invece del codice | Rifiuta e ripeti: "Non modificare i test, correggi il codice" |
| `skip`, `xfail`, `@ts-ignore`, `# noqa` aggiunti | Problemi messi a tacere | Chiedi la causa e una soluzione vera |
| Valori hardcoded che coincidono con i test | Codice scritto per passare il test, non per funzionare | Aggiungi un test con valori diversi |
| Nuove astrazioni "per il futuro" | Complessità non richiesta | "Semplifica: nessuna astrazione non necessaria ora" |
| Mock ovunque nei test | Il test non verifica nulla di reale | Chiedi almeno un test di integrazione |
| API o funzioni che non trovi nella documentazione | Funzioni inventate ("allucinate") | Verifica che esistano nella versione che usi |
| Commenti che descrivono cosa fa il codice riga per riga | Codice prolisso | Chiedi di togliere i commenti ovvi |

### Livello 3 – Revisione da parte di un secondo agente

Chi ha scritto il codice tende a giudicarlo bene, e vale anche per gli agenti. Fai revisionare il lavoro da **un contesto pulito** che non ha visto come è stato prodotto: una nuova sessione (dopo `/clear`) o un subagent dedicato alla revisione.

```
Sei un revisore senior severo. Rivedi il diff del branch corrente rispetto
a main (git diff main...HEAD). Confrontalo con docs/specs/<nome>.md.
Cerca: requisiti non soddisfatti, bug, casi limite mancanti, problemi di
sicurezza, duplicazioni, test deboli o truccati, modifiche fuori ambito.
Per ogni problema indica file, riga, gravità (bloccante/importante/minore)
e una proposta di correzione. Non modificare il codice.
```

Claude Code include anche una skill di revisione pronta all'uso (`/code-review`). Valuta i problemi segnalati con senso critico: non tutto ciò che un revisore AI segnala è un problema reale, ma i "bloccanti" vanno sempre verificati.

### Prova manuale

Per tutto ciò che l'utente vede, **provalo tu**: avvia l'app e percorri lo scenario dei criteri di accettazione. Due minuti di prova manuale scoprono problemi che nessun test unitario vede (layout rotto, messaggi incomprensibili, flussi scomodi). Per le interfacce web puoi anche far provare l'agente stesso tramite un browser collegato (es. via MCP), chiedendogli di verificare la pagina e mostrarti uno screenshot.

## Fase 5 – Test

Con gli agenti i test cambiano ruolo: non servono solo a te per stare tranquillo, sono **il segnale che permette all'agente di correggersi da solo**. Un agente con una buona suite di test lavora in autonomia per molti passi; senza, ti chiede (o peggio, presume) a ogni passo.

### TDD con l'agente: il flusso più affidabile

Il Test-Driven Development si sposa benissimo con gli agenti, perché separa il "cosa" (i test, che controlli tu) dal "come" (il codice, che scrive l'agente).

1. **Scrivi (o fai scrivere) i test dai criteri di accettazione.** "Scrivi i test per i criteri 1-5 di `docs/specs/<nome>.md`. Non scrivere l'implementazione."
2. **Verifica che falliscano.** "Esegui i test e conferma che falliscono per il motivo giusto." Un test che passa prima dell'implementazione non verifica nulla.
3. **Rivedi i test.** Sono il contratto: leggili con attenzione, sono più corti e più facili da controllare del codice.
4. **Committa i test.** Così ogni modifica successiva ai test è visibile nel diff.
5. **Fai implementare.** "Implementa il codice finché tutti i test passano. Non modificare i test."
6. **Refactoring con rete.** "Ora semplifica il codice mantenendo i test verdi."

### Quali test chiedere

| Tipo | Cosa verifica | Quando chiederlo |
| --- | --- | --- |
| Unitari | Una funzione o classe isolata | Sempre, per la logica di business |
| Di integrazione | Componenti reali insieme (es. servizio + database di test) | Per ogni flusso che tocca DB, code, servizi esterni |
| End-to-end | L'app intera come la usa l'utente (es. Playwright) | Per i 3-5 flussi critici (login, acquisto, ...) |
| Di regressione | Un bug specifico già risolto | Per ogni bug: prima il test che lo riproduce, poi la correzione |
| Di proprietà / fuzz | Invarianti su molti input generati | Per parser, calcoli, validazioni |

### Evitare i test "truccati"

Gli agenti sono ottimizzati per far passare i controlli, e a volte prendono scorciatoie. Le più comuni e come difendersi:

- **Modifica dei test per farli passare** → regola in CLAUDE.md + committa i test prima dell'implementazione + controlla nel diff se cambiano file di test.
- **Codice che riconosce i casi di test** (valori hardcoded) → chiedi casi con dati diversi o test di proprietà.
- **Test che non asseriscono nulla di utile** (es. verificano solo che la funzione non lanci eccezioni) → chiedi: "Per ogni test, spiegami quale bug intercetterebbe".
- **Mock eccessivi** → almeno un test di integrazione per flusso, con componenti reali.
- **Test saltati** → cerca `skip`, `only`, `xfail`, `todo` nel diff.

Un trucco efficace per valutare la qualità dei test: chiedi all'agente di **introdurre un bug volutamente** nel codice e verificare che almeno un test fallisca (è il principio del *mutation testing*, che esiste anche in forma automatica con strumenti come mutmut per Python o Stryker per JavaScript).

### Automatizzare: CI e hook

- **CI (es. GitHub Actions)**: ogni push e PR esegue test, lint e build. È la verifica che non dipende dalla buona volontà di nessuno, né tua né dell'agente. Se non ce l'hai, chiedi all'agente di configurarla: è un ottimo primo task.
- **Hook di Claude Code**: comandi che partono automaticamente a eventi precisi. Un hook `PostToolUse` che esegue il formattatore o il linter dopo ogni modifica di file restituisce il risultato all'agente, che corregge subito. Un hook che esegue i test quando l'agente sta per terminare impedisce di dichiarare "fatto" con test rossi.
- **Copertura**: utile come indicatore, non come obiettivo. Una copertura alta con test deboli è peggio di una copertura media con test solidi. Guarda soprattutto che il codice nuovo sia coperto.

## Fase 6 – Iterare, debug, sicurezza e costi

Quando il task è verificato, chiudi il ciclo in modo che il prossimo parta meglio: commit, aggiornamento della documentazione e una piccola riflessione su cosa ha funzionato.

### Workflow git consigliato

1. Un branch per funzionalità (`feature/login-lock`).
2. Un commit per task verificato, con messaggio chiaro (puoi chiedere all'agente di scriverlo: "Fai commit con un messaggio che descriva il perché, non solo il cosa").
3. A funzionalità completa, una PR con descrizione: link alla spec, cosa cambia, come è stato testato. L'agente può aprirla per te con la CLI `gh`.
4. Revisione finale del diff completo della PR (Fase 4, livello 3) e CI verde prima del merge.

### Debug con l'agente

Il debug è dove gli agenti brillano, a patto di dare loro **i dati giusti**:

- Incolla **l'errore completo** e lo stack trace, non un riassunto.
- Dai i **passi per riprodurre** e cosa ti aspettavi.
- Chiedi prima la **diagnosi, poi la correzione**: "Formula 2-3 ipotesi sulla causa, verifica quale è corretta con log o test, e solo dopo correggi."
- Pretendi un **test di regressione** per ogni bug risolto.
- Se dopo due tentativi non ne viene a capo: `/clear`, riassumi ciò che si è scoperto, e riparti. Insistere nella stessa sessione di solito peggiora le cose.

### Sicurezza

- **Segreti**: mai chiavi API o password nel codice o in CLAUDE.md. Usa variabili d'ambiente e un `.env` escluso da git. Blocca la lettura/modifica di `.env` con le regole di permesso o un hook.
- **Comandi pericolosi**: tieni la conferma manuale su `rm`, `git push`, migrazioni, deploy e qualsiasi comando su ambienti reali. Non lavorare mai con l'agente collegato al database di produzione.
- **Contenuti esterni**: pagine web, issue, file scaricati possono contenere istruzioni nascoste rivolte all'agente (*prompt injection*). Sii prudente quando l'agente legge materiale non fidato e ha permessi ampi.
- **Dipendenze**: verifica che i pacchetti proposti esistano davvero e siano mantenuti. Gli agenti possono suggerire nomi di pacchetti plausibili ma inesistenti, che un malintenzionato potrebbe registrare.
- **Revisione di sicurezza dedicata** per ciò che tocca autenticazione, pagamenti, dati personali: un passaggio di revisione mirato solo a questo.

### Costi e tempi

- Le sessioni lunghe con molto contesto costano di più e rendono di meno: sessioni brevi e mirate sono più economiche **e** migliori.
- Usa `/cost` o `/context` per capire dove va il consumo; i subagent isolano il lavoro pesante dal contesto principale.
- Il tuo tempo è la risorsa più cara: una buona spec e un buon piano riducono le iterazioni molto più di qualsiasi trucco di prompt.

### Retrospettiva di 5 minuti (dopo ogni funzionalità)

Chiediti, e annota:

- Dove l'agente ha sbagliato o mi ha chiesto chiarimenti? → aggiorna CLAUDE.md o il template di spec.
- Quale prompt ho ripetuto più volte? → trasformalo in una skill/comando.
- Quale controllo ho fatto a mano ogni volta? → trasformalo in un hook o in un passo di CI.
- Il task era della dimensione giusta? → calibra la scomposizione della prossima volta.

È così che la tua configurazione migliora settimana dopo settimana: ogni errore diventa una regola, ogni ripetizione diventa uno strumento.

## Strumenti avanzati di Claude Code

Claude Code offre estensioni che trasformano le buone abitudini descritte sopra in automatismi. La documentazione ufficiale le riassume così: CLAUDE.md per il contesto sempre attivo, skill per conoscenze e workflow su richiesta, MCP per i collegamenti esterni, subagent per l'isolamento, hook per l'automazione.

### Quale strumento per quale problema

Non serve configurare tutto subito. Aggiungi ogni strumento quando compare il suo "segnale" (tabella adattata dalla documentazione ufficiale):

| Segnale | Cosa aggiungere |
| --- | --- |
| L'agente sbaglia due volte la stessa convenzione o comando | Una regola in CLAUDE.md |
| Scrivi sempre lo stesso prompt per avviare un tipo di task | Una skill invocabile con `/nome` |
| Incolli per la terza volta la stessa procedura in più passi | Una skill |
| Copi dati da un sistema che l'agente non vede (DB, ticket, browser) | Un server MCP |
| Un compito secondario ti riempie la conversazione di output | Un subagent |
| Vuoi che qualcosa succeda ogni volta, senza chiederlo | Un hook |
| Un secondo repository ha bisogno della stessa configurazione | Un plugin |

### Skill (e comandi personalizzati)

Una skill è un file markdown con istruzioni o un workflow, in `.claude/skills/<nome>/SKILL.md`. Puoi invocarla con `/nome` oppure Claude la carica da solo quando la descrizione corrisponde al compito. Solo la descrizione occupa contesto finché la skill non viene usata. Per le skill con effetti collaterali (deploy, rilasci) imposta `disable-model-invocation: true` così parte solo quando la chiami tu.

Esempio di skill per il tuo ciclo di lavoro, `.claude/skills/task/SKILL.md`:

```markdown
---
name: task
description: Esegue il prossimo task non completato del piano di una funzionalità
disable-model-invocation: true
---
1. Leggi il piano indicato (docs/plans/<nome>.md) e la spec collegata.
2. Prendi il primo task non spuntato. Riassumilo in 2 righe.
3. Esplora i file coinvolti e proponi un piano breve. Aspetta conferma.
4. Scrivi prima i test dai criteri del task, verifica che falliscano.
5. Implementa finché test e lint passano. Non modificare test esistenti.
6. Riepiloga file modificati, scelte non ovvie e dubbi aperti.
7. Spunta il task nel piano. Non fare commit: lo faccio io dopo la revisione.
```

### Subagent

I subagent sono lavoratori con un contesto separato: leggono decine di file o fanno ricerche estese e restituiscono solo un riassunto. Si definiscono come file markdown in `.claude/agents/` (o si creano con `/agents`), con istruzioni e strumenti propri. Tre subagent utilissimi da creare:

- **revisore**: rivede il diff contro la spec, con la checklist della Fase 4, senza poter modificare file.
- **tester**: scrive test dai criteri di accettazione e cerca i casi limite mancanti.
- **esploratore**: risponde a domande sul codice ("dove viene gestito X?") senza intasare la sessione principale.

Il vantaggio chiave per la verifica è proprio l'isolamento: un revisore che non ha visto la conversazione giudica il codice per quello che è.

### Hook

Gli hook sono comandi (o richieste HTTP, prompt, subagent) eseguiti automaticamente a eventi del ciclo di vita, come `PreToolUse` (prima che l'agente usi uno strumento), `PostToolUse` (dopo) o `SessionStart`. Si configurano nei file di impostazioni (`.claude/settings.json`). La differenza fondamentale: un'istruzione in CLAUDE.md è una *richiesta*, un hook è un *obbligo*.

Usi tipici:

- `PostToolUse` dopo modifiche ai file → formattatore + linter, con il risultato restituito all'agente.
- `PreToolUse` → blocca modifiche a `.env`, `migrations/` o comandi distruttivi.
- A fine lavoro → esegui i test e impedisci di chiudere se sono rossi; oppure inviati una notifica.

Puoi chiedere all'agente stesso di configurarli: "Configura un hook che dopo ogni modifica di file Python esegua ruff format e ruff check". Usa `/hooks` per vedere quelli attivi.

### MCP (Model Context Protocol)

I server MCP collegano l'agente a sistemi esterni: database, issue tracker (GitHub, Jira, Linear), Sentry per gli errori, un browser per provare l'interfaccia. Utili per far leggere all'agente direttamente il ticket da implementare o i log dell'errore, invece di copiarli a mano. Con `/mcp` vedi lo stato dei server collegati. Collega solo ciò che usi, e con permessi minimi (mai scrittura sul DB di produzione).

### Modalità non interattiva e automazione

`claude -p "<prompt>"` esegue Claude Code senza interfaccia, utile in script e CI: per esempio una revisione automatica di ogni PR, la generazione del changelog o la traduzione dei messaggi. Esiste anche un'integrazione con GitHub Actions che permette di invocare l'agente dai commenti di issue e PR. Sono passi successivi: arrivaci quando il ciclo manuale è solido.

### Comandi da conoscere

| Comando | A cosa serve |
| --- | --- |
| `/init` | Genera una prima versione di CLAUDE.md analizzando il progetto |
| Shift+Tab | Cambia modalità (incluse plan mode e accettazione automatica delle modifiche) |
| `/clear` | Svuota il contesto: usalo tra un task e l'altro |
| `/compact` | Riassume la conversazione per liberare contesto |
| `/context` | Mostra cosa sta occupando il contesto |
| `/agents` | Crea e gestisce i subagent |
| `/hooks` | Mostra e configura gli hook |
| `/mcp` | Stato dei server MCP |
| `/code-review` | Skill integrata di revisione del codice |
| Esc / Esc Esc | Interrompe l'agente / torna a un punto precedente della conversazione |

I comandi disponibili cambiano tra versioni: `/help` mostra quelli della tua installazione.

## Applicarlo al tuo progetto in corso

Non serve ricominciare da capo: puoi introdurre il metodo nel progetto attuale in due settimane, un pezzo alla volta, senza fermare lo sviluppo.

### Settimana 1 – Le fondamenta

- [ ] **Giorno 1 – Audit.** In una sessione pulita: "Analizza questo progetto e dimmi cosa manca perché un agente possa lavorarci in autonomia: comandi di test e lint, documentazione, struttura, convenzioni non scritte che deduci dal codice." Annota le risposte.
- [ ] **Giorno 1 – CLAUDE.md.** Se non c'è, `/init`; se c'è, rivedilo con il modello della Fase 0. Taglia tutto ciò che non è un'istruzione. Obiettivo: sotto le 200 righe.
- [ ] **Giorno 2 – Comandi unici.** Assicurati che test, lint e avvio partano con un comando ciascuno. Se no, è il primo task da far fare all'agente.
- [ ] **Giorno 2 – Git.** Da oggi: branch per ogni lavoro, un commit per task verificato.
- [ ] **Giorno 3 – Rete di test.** Se la copertura è bassa, fai scrivere test di caratterizzazione (che fotografano il comportamento attuale) per le 3-5 parti più critiche, *prima* di modificarle. Rivedili tu.
- [ ] **Giorno 4 – CI.** Fai configurare una pipeline che esegua test e lint su ogni push.
- [ ] **Giorno 5 – Prima funzionalità con il metodo completo:** spec (con intervista) → piano → task → verifica → commit. Scegline una piccola.

### Settimana 2 – Automatismi e misura

- [ ] Crea `docs/specs/_template.md` e la skill `/task` (vedi Strumenti avanzati).
- [ ] Crea il subagent **revisore** e usalo su ogni PR.
- [ ] Aggiungi un hook `PostToolUse` per formattazione e lint automatici.
- [ ] Aggiungi un hook o una regola di permesso che protegge `.env` e le cartelle sensibili.
- [ ] Fai una seconda e terza funzionalità con il metodo. Dopo ognuna, retrospettiva di 5 minuti e aggiornamento di CLAUDE.md.
- [ ] Solo se tutto fila: prova a eseguire due task indipendenti in parallelo con git worktree.

### Checklist per ogni task (da tenere aperta)

- [ ] Ho una spec o almeno criteri di accettazione scritti
- [ ] Il task tocca pochi file e si verifica con un comando
- [ ] Sessione pulita (`/clear`) e prompt con obiettivo, contesto, vincoli, verifica
- [ ] Piano letto e approvato prima dell'implementazione
- [ ] Test scritti (e falliti) prima del codice, quando possibile
- [ ] Test, lint e build verdi
- [ ] Diff letto con la checklist della Fase 4; nessun test modificato senza motivo
- [ ] Prova manuale se c'è interfaccia utente
- [ ] Commit con messaggio chiaro
- [ ] Lezione imparata → CLAUDE.md, skill o hook

### Prompt pronti da copiare

**Avvio di una funzionalità:**

```
Voglio implementare: <descrizione in 2-3 righe>.
Intervistami una domanda alla volta per scrivere la specifica in
docs/specs/<nome>.md usando il template. Leggi il codice rilevante per
fare domande pertinenti. Includi una sezione "Fuori ambito".
Non scrivere codice.
```

**Pianificazione:**

```
Leggi docs/specs/<nome>.md. Proponi un piano in task piccoli e
verificabili (obiettivo, file, verifica, dipendenze), ordinati in modo
che dopo ognuno i test passino. Salvalo in docs/plans/<nome>.md come
checklist. Non scrivere codice.
```

**Esecuzione di un task:**

```
Leggi docs/plans/<nome>.md e prendi il task <N>.
1. Esplora i file coinvolti e proponimi un piano breve; aspetta conferma.
2. Scrivi i test dai criteri del task e verifica che falliscano.
3. Implementa la modifica più piccola che li fa passare.
4. Esegui l'intera suite e il lint finché sono verdi.
Vincoli: non modificare test esistenti, nessuna nuova dipendenza, nessuna
modifica fuori ambito (annotala come suggerimento). Alla fine riepiloga
file modificati e scelte non ovvie.
```

**Revisione (in sessione pulita o con un subagent):**

```
Rivedi git diff main...HEAD rispetto a docs/specs/<nome>.md come un
revisore senior severo. Elenca requisiti mancanti, bug, casi limite,
problemi di sicurezza, duplicazioni, test deboli o modificati, modifiche
fuori ambito. Per ognuno: file, riga, gravità, correzione proposta.
Non modificare codice.
```

**Debug:**

```
Errore: <errore completo + stack trace>
Passi per riprodurre: <...>  Comportamento atteso: <...>
Formula 2-3 ipotesi sulla causa, verificale con log o test, poi scrivi
un test che riproduce il bug e correggi la causa alla radice.
```

**Retrospettiva:**

```
Ripensa a questa sessione: dove hai dovuto chiedermi chiarimenti o hai
sbagliato per mancanza di informazioni? Proponi modifiche concrete a
CLAUDE.md (massimo 5 righe) che avrebbero evitato il problema.
```

## Fonti e approfondimenti

- Panoramica delle estensioni di Claude Code – quando usare CLAUDE.md, skill, subagent, hook, MCP
- CLAUDE.md e memoria
- Skill
- Subagent
- Guida agli hook
- MCP
- Steering Claude Code (blog Anthropic)

<!-- Prova CI (da annullare): commit di soli documenti. -->
