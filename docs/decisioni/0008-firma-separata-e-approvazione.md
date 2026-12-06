# 0008 · Firma degli aggiornamenti separata, con approvazione

Stato: in vigore. Precisa la [0007](0007-aggiornamento-automatico-firmato.md) su dove e quando si usa la chiave di firma.

## Decisione
- «Installer desktop» (`.github/workflows/desktop-release.yml`) fa, dopo la CI completa, quattro job distinti:
  1. **controlli**: tag uguale alla versione di `package.json`, commit del tag su `main`, scelta dell'environment della firma e riepilogo per chi approva;
  2. **compilazione** su Windows, senza nessun segreto, con `npm ci --ignore-scripts`;
  3. **firma**: l'unico job collegato a un environment e l'unico che riceve la chiave; parte solo con l'approvazione di Niko, installa solo la CLI di Tauri di `.github/firma/`, firma l'installer, controlla la firma con la chiave pubblica delle app e prepara `latest.json`;
  4. **pubblicazione**, solo per un tag: l'unico job che scrive sul repository, crea la release sul tag che esiste già e non vede la chiave.
- La chiave privata sta solo negli environment (`firma-rilascio` per i tag `v*` e per `main`) e, fuori da GitHub, nel gestore di password di Niko. Nessun segreto di firma a livello di repository.
- L'avvio a mano del workflow è solo una prova: firma e controlla, ma non pubblica.
- I tag di rilascio li crea sempre Niko dal suo PC. All'agente creare o pushare tag è vietato dai permessi di Claude Code e da un hook; su GitHub un Tag ruleset riserva i tag `v*` agli amministratori.
- La chiave e la chiave pubblica restano le stesse: le app già installate continuano ad accettare gli aggiornamenti.

## Perché
- Un aggiornamento accettato dalle app degli ufficiali deve essere passato da Niko: con l'approvazione sul job di firma la chiave si può usare solo dopo quel clic, quando CI, controlli e compilazione sono già verdi.
- Tenere la chiave fuori dalla compilazione riduce il codice che gira dove la chiave è disponibile: il job di firma non installa le dipendenze dell'app.
- Il controllo della firma prima della pubblicazione ferma un aggiornamento che le app rifiuterebbero (per esempio con la chiave sbagliata nell'environment).
- Un agente che usa le credenziali di Niko non si distingue da Niko per GitHub: per questo il divieto dei tag sta nei permessi dell'agente, e i tag li crea una persona.

## Alternative scartate
- Compilazione e firma nello stesso passo, con la chiave nei segreti di repository (come fino alla v1.0.1): la chiave era disponibile a tutta la compilazione e la release usciva senza approvazione.
- Firma sul PC di Niko: torna a dipendere dal PC di chi rilascia, che la 0007 voleva evitare, e mette la chiave su una macchina di lavoro.
- Tag creati dall'agente con la conferma di Niko: chi conferma vede solo il testo del comando, e per GitHub l'agente non si distingue da un amministratore.

## Conseguenze
- A ogni rilascio: Niko crea e pusha il tag dal suo PC e approva la firma dopo aver controllato evento, ref, versione ed environment (procedura in `docs/rilascio.md`).
- La separazione protegge la chiave, non il contenuto dell'installer: contro una dipendenza compromessa restano i lockfile con le impronte, `npm ci --ignore-scripts` e la CI obbligatoria.
- Il controllo del commit su `main` ferma gli errori, non chi ha accesso in scrittura: la protezione dei tag è il Tag ruleset.
- Dettagli, criteri e prove: `docs/specs/firma-rilascio.md` e `docs/plans/firma-rilascio.md`.
