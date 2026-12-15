# Race Control Dashboard

Strumenti per organizzare e dirigere le gare endurance a lobby. Le parti sono due:

- l'**app desktop** (Windows, macOS, Linux) per Organizzazione, Direzione Gara e Commissari Sportivi;
- il **sito dei risultati**, pubblico, dove tutti vedono gare e classifiche e i piloti mandano ticket e proteste.

App e sito usano gli stessi dati, salvati online: quello che si inserisce nell'app compare subito sul sito.

## Accesso e ruoli

Si entra nell'app con il proprio account **Discord**: la password la vede solo Discord. L'account deve essere nel server Discord della lega con almeno uno di questi ruoli, e ognuno vede solo le sezioni del suo ruolo:

| Ruolo | Sezioni |
| --- | --- |
| **Organizzazione** | Gestione campionati, Gestione equipaggi |
| **Direttore Gara** | Strumenti pre-gara, Strumenti della Direzione Gara, notifiche dei ticket di disconnessione |
| **Commissari Sportivi** | Strumenti dei Commissari Sportivi, notifiche delle proteste |

Le sezioni di un altro ruolo non compaiono, e anche aprendo il loro indirizzo si vede "Pagina non trovata".
Con **Ricorda l'accesso** l'app ti riconosce al prossimo avvio e ricontrolla ogni volta il ruolo: chi lo perde non entra più. **Esci**, nella tendina in alto a destra, chiude la sessione.
App e sito usano due applicazioni Discord separate: l'accesso fatto sul sito vale solo per il sito, quello dell'app solo per l'app. Il server accetta solo questi accessi: un accesso Discord concesso a un'altra applicazione non vale, anche se l'account ha il ruolo.
Per gli amministratori: dopo aver assegnato un ruolo nel server Discord, o dopo che un pilota è entrato nel server, l'accesso alla parte corrispondente può richiedere fino a 1 minuto. I ruoli letti dal bot restano in memoria 1 minuto, e anche un rifiuto per «non membro del server».

## L'app

La home accoglie con un saluto e mostra le card degli strumenti, divise per sezione; da ogni strumento "Tutti gli strumenti" riporta alla home.

In tutte le tabelle valgono le stesse regole:

- un clic sulla testata di una colonna ordina A→Z, un secondo clic Z→A;
- il **clic destro** su una riga la seleziona o la deseleziona; con almeno una riga selezionata compare **Elimina**, che chiede conferma;
- la freccia a destra della riga apre il **dettaglio**, in sola lettura: **Modifica** rende i campi modificabili, **Salva** li controlla e li salva. **Annulla**, o uscire dalla pagina durante la modifica, chiede conferma prima di perdere le modifiche.

### Gestione campionati

- **Crea campionato**: tre schede. In **Generale** il **nome** (unico) e le **durate di gara**, da una a tre, in ore intere. Per ogni durata si indica anche la **durata dello stint**, da 60 a 180 minuti, da cui vengono gli stint (al massimo 12, e la gara deve dividersi in stint interi) e i cambi pilota attesi: una gara di 6 ore con stint da 60 minuti ha 6 stint e 5 cambi pilota. La **X** toglie una durata; una riga lasciata vuota non conta. Poi le **vetture ammesse**: il campo apre l'elenco delle auto del catalogo con una casella di spunta per ognuna, e le vetture scelte compaiono nel campo come clip, ognuna con la **X** per toglierla. Il filtro **Gruppo delle vetture** accanto mostra nell'elenco solo le vetture di un gruppo (Gr.1–Gr.4), per trovarle prima. Infine **qualifiche e proteste**, da menu con valori fissi e obbligatori:
    - **anticipo delle qualifiche** sulla partenza della gara (1, 2, 3, 6, 12 ore, 1, 2, 3, 5, 7 giorni) e **durata delle qualifiche** (da 10 a 120 minuti);
    - **proteste dopo le qualifiche**: si mandano dall'inizio delle qualifiche fino a 1, 2, 3, 6, 12 ore o 1 giorno dopo la loro fine;
    - **proteste dopo la gara**: dall'inizio della gara fino a 6, 12 ore o 1, 2, 3, 5, 7 giorni dopo la fine.

    Le qualifiche con le loro proteste devono finire prima della partenza della gara: le due finestre non si sovrappongono e il sistema capisce dall'orario di invio se una protesta riguarda le qualifiche o la gara. I campionati creati prima tengono 2 giorni dopo la gara e vanno completati con le qualifiche alla prima modifica.
  - **Gestione stint**: per ogni durata l'**orario di partenza** (ora italiana, obbligatorio); sotto compaiono gli orari di inizio di tutti gli stint, calcolati da soli. Creando una gara, scelta la durata, l'ora di inizio si compila con questo orario e l'ora di fine con inizio + durata (anche il giorno dopo, se la gara supera la mezzanotte); cambiando a mano l'inizio, la fine si ricalcola.
  - **Impostazioni di sessione**: le impostazioni della stanza di Gran Turismo 7, con le stesse sezioni e lo stesso ordine del gioco (Impostazioni gara, Impostazioni regolamento, Impostazioni penalità, Limitazioni opzioni di guida): menu, slider (con "Nessun limite" o "Predefinita" all'estrema sinistra dove il gioco li prevede) e caselle delle mescole. Come nel gioco, rifornimento e carburante iniziale si attivano con il consumo sopra 0x, le mescole con le gomme "Da corsa" e il cambio di mescola obbligato con almeno una sosta; "Opzioni impostazioni" resta su "Tutti". Sotto ogni voce c'è il valore per la **qualifica**: la prima volta che si sceglie quello della gara, la qualifica prende lo stesso, poi si cambia a parte. Soste minime, cambio di mescola obbligato, tempo per completare la gara e penalità della corsia dei box valgono solo per la gara. Le impostazioni si salvano con il campionato e serviranno per il briefing pre-gara.

  I campionati creati prima hanno le impostazioni iniziali del gioco e vanno completati con gli orari di partenza alla prima modifica.
- **Gestisci campionato**: tabella dei campionati con durate, stint e numero di vetture ammesse. Nel dettaglio si modificano tutti i dati:
  - un nuovo nome passa anche alle gare e agli equipaggi del campionato;
  - una durata già usata da qualche gara non si può togliere né cambiarne lo stint;
  - una vettura usata da almeno un equipaggio del campionato non si può togliere (la sua casella resta spuntata e bloccata).

  Con il clic destro si eliminano i campionati selezionati. Gli equipaggi collegati perdono quel campionato e chi non ne ha altri resta con "Nessuno". Un campionato con gare salvate non si può eliminare: prima vanno eliminate le sue gare.
- **Gestisci vetture**: tabella delle vetture Gr.1–Gr.4 con costruttore, modello, gruppo, potenza e peso di serie, trasmissione, potenza e peso con il **BoP Midspeed**, **% limitatore** (potenza BoP ÷ potenza di serie, arrotondata all'unità) e **zavorra** (peso BoP − peso di serie, negativa se il BoP toglie peso), con ricerca e filtro per gruppo.
  - **Aggiorna dati** fa scaricare al server i dati di serie dal catalogo ufficiale di Gran Turismo 7 (gran-turismo.com) e il BoP Midspeed da gt-engine.com, e mostra l'**anteprima**: vetture nuove, con dati cambiati, eliminate, e quelle non più nei siti che restano perché usate da equipaggi o gare.
  - Se un'auto ha un nome diverso nei due siti (per esempio "BMW M3 GT '11" e "M3 GT3 '11"), compare tra le **vetture senza BoP trovato**: si sceglie a mano la corrispondente di gt-engine (o "Nessuna") e si ricalcola l'anteprima. Le scelte restano per i prossimi aggiornamenti.
  - **Invia al server**, dopo una conferma, salva. Le vetture già usate restano collegate a equipaggi, gare e campionati. Se un sito non risponde o è cambiato, non si salva nulla e l'app lo dice.
- **Gestisci tracciati**: tabella dei tracciati con **nazione**, **tracciato**, **configurazione**, **lunghezza** (in km e in miglia), **reversibile** (si può correre al contrario) e il link alla **mappa**, con i filtri Nazione → Tracciato → Configurazione. I tracciati non si aggiungono a mano: arrivano solo da qui.
  - **Aggiorna dati** fa leggere al server l'elenco del wiki di Gran Turismo (gran-turismo.fandom.com, "Gran Turismo 7/Track List") e le mappe di gt-engine.com, e mostra l'**anteprima**: configurazioni nuove, con dati cambiati, eliminate, e quelle non più nel wiki che restano perché usate da gare.
  - Le mappe si abbinano da sole per nome. Quelle che non si trovano compaiono tra le **configurazioni senza mappa**: si sceglie a mano la mappa (o "Nessuna") e si ricalcola l'anteprima. Le scelte restano per i prossimi aggiornamenti. Le mappe servono per il briefing pre-gara e non sono nostre: sotto va citato gt-engine.com con il link.
  - Al primo aggiornamento i vecchi tracciati (quelli importati prima dal CSV) passano alla configurazione del wiki con lo stesso nome o con il nome più simile, e le gare restano collegate. Quelli usati da gare senza una configurazione corrispondente compaiono tra i **vecchi tracciati usati da gare**: si sceglie la configurazione o "Nessuna" (le gare restano senza tracciato).
  - **Invia al server**, dopo una conferma, salva.
- **Gestisci gare**: tabella delle gare (campionato, round, nome, tracciato, data, ultima modifica), con filtri per campionato, tracciato e intervallo di date. **Crea gara** apre un form a tre schede (le stesse nel dettaglio di una gara):
  - **Anagrafica**: nome della gara (facoltativo); **campionato**, da tutti quelli creati; **durata**, solo tra quelle del campionato, scelta da sola se è una sola; **round** (1–99); **data e ora di inizio** e **data e ora di fine**, in ora italiana, obbligatorie (le ore e i minuti si scelgono dai menu, a 24 ore; a 12 ore con AM/PM solo con l'app in inglese), anche nel futuro: le gare si possono inserire in anticipo. Facoltativi il **tracciato** (si sceglie Nazione → Tracciato → Configurazione, con la lunghezza in km e miglia, anche in versione al contrario se prevista) e i **giri totali**.
  - **Qualifiche**: l'ordine delle qualifiche su 14 posizioni, come la scheda Gara (soli equipaggi del campionato, vettura della riga, doppioni segnalati), con il **tempo Q1** e il **tempo Q2**, cioè il miglior giro di ogni sessione (es. `1:58.432`; si può scrivere anche con la virgola e diventa `M:SS.DDD` uscendo dalla casella). I tempi sono facoltativi; il tempo Q2 c'è solo nelle posizioni 1–4 e 8–11.
  - **Gara**: l'ordine di arrivo su 14 posizioni, con i soli equipaggi del campionato. Ogni riga ha la vettura (quella che l'equipaggio usa in quel campionato, che resta legata alla gara anche se poi cambia auto), i **giri completati** e il **distacco** facoltativo dal primo (es. `1:05,320`). Le righe vuote sono ammesse; un equipaggio ripetuto viene segnalato.

  Eliminare una gara cancella anche classifica, cambi pilota e penalità. Le proteste per una gara si possono mandare dal sito nelle finestre scelte nel campionato: durante le qualifiche e fino alla finestra dopo la loro fine, e dall'inizio della gara fino alla finestra dopo la fine. Sul sito le gare compaiono anche prima di iniziare, con meteo e documentazione.

### Gestione equipaggi

- **Crea equipaggio**: **nome** (lettere, numeri e spazi), **numero** (0–999) e **colore**, obbligatori. I **campionati** si aggiungono da un menu: un equipaggio può partecipare a più campionati insieme, oppure a nessuno. In ogni campionato si sceglie l'**auto** tra le vetture ammesse in quel campionato; la **X** toglie il campionato. Il colore si sceglie da un cerchio che apre la tabella dei colori, con il codice esadecimale e i valori HSV. Facoltativi:
  - il **Canale Discord**, dove il bot scrive i risultati dei ticket di disconnessione;
  - il **Ruolo Discord**: chi ha quel ruolo appartiene all'equipaggio per ticket e proteste del sito, anche se il ruolo cambia nome. È l'unico modo in cui il sito riconosce l'equipaggio: senza ruolo collegato i suoi piloti non possono mandare ticket né proteste. Un ruolo può essere collegato a un solo equipaggio; un pilota che ha i ruoli di due equipaggi viene fermato finché non gliene resta uno. Se un ruolo viene cancellato e ricreato su Discord ha un ID nuovo e va ricollegato. Invece di copiare l'ID da Discord si può scegliere il ruolo dal menu **Scegli dal server Discord**, che elenca i ruoli del server con nome e ID e segna quelli già collegati a un altro equipaggio; se il bot della lega non risponde, il menu non compare e l'ID si incolla a mano.

  Numero, nome e ruolo devono essere unici.
- **Gestisci equipaggio**: tabella degli equipaggi con ricerca per numero o nome, filtri per auto, per campionato (anche "Nessuno") e per **Ruolo Discord** ("Da collegare": equipaggi in campionato senza ruolo collegato), e un avviso sugli equipaggi con dati mancanti (un campionato senza auto, il colore, il ruolo Discord se l'equipaggio è in un campionato). Senza ruolo collegato i piloti dell'equipaggio non possono mandare ticket né proteste dal sito: va collegato a tutti gli equipaggi in campionato. Un equipaggio che compare in una gara, in una penalità o in un cambio pilota non si può eliminare.

### Strumenti pre-gara

- **Crea briefing pre-gara**: in costruzione.
- **Crea pattern meteo**: tabella di tutte le gare, anche future. Nel dettaglio di una gara ci sono una riga per la **qualifica**, con 2 slot, e una riga per ogni **stint** della gara (dalla durata e dallo stint del campionato), con 9 slot ciascuna. Ogni slot ha un menu con i valori da S01 a S13, da C01 a C06 e da R01 a R08, e accanto l'icona del meteo scelto: S01–S07 sole, S08–S13 sole con leggera nebbia, C01–C03 nuvole leggere, C04–C06 nuvole dense, R01–R04 pioggia leggera, R05–R08 pioggia pesante. Si salva solo con tutti gli slot compilati; il pattern salvato compare sul sito, nella scheda **Meteo** della gara.

### Strumenti della Direzione Gara

Ognuno riproduce un foglio Excel della Direzione Gara, con gli stessi calcoli:

- **Calcolatore di giri**: stato dello stint e giri da impostare nella lobby successiva.
- **Calcolatore deficit BoP**: penalità in secondi per un'auto fuori dai valori di peso e potenza del BoP.
- **Gestisci disconnessioni**: il tempo di attesa da comunicare a un team dopo una disconnessione, per P1 e per P2–P14; la lunghezza della pista arriva dal tracciato scelto.
  - L'interruttore **Ticket dal sito** apre o chiude l'invio dei ticket di disconnessione dal sito.
  - Il riquadro **Ticket da gestire** elenca i ticket arrivati. Il clic su un ticket compila il calcolatore e **Invia risultato** manda al pilota il tempo di attesa con il dettaglio del calcolo: il pilota lo vede sul sito e il bot lo scrive nel canale Discord dell'equipaggio.

I valori dei calcolatori restano salvati sul computer: chiudere e riaprire l'app durante la gara non perde nulla.

### Strumenti dei Commissari Sportivi

- **Gestisci proteste**: le proteste mandate dal sito, con gara, sessione (qualifiche o gara), equipaggi coinvolti, stint (solo per la gara), giro, curva, descrizione e video (caricato o da YouTube). Nel dettaglio, l'**Esito** è definitivo:
  - **Respingi protesta** acceso: la protesta è respinta, con la motivazione obbligatoria;
  - spento: la protesta è accolta e si decide la **penalità** per le vetture coinvolte: decisione per ogni vettura (reprimenda, secondi, posizioni in griglia, squalifica), articolo violato, documento e motivazione.

  La penalità va nel referto della gara, con la traduzione inglese automatica della motivazione. Alla terza reprimenda nel campionato scatta in automatico +1 posizione in griglia nella gara successiva. Sul sito l'equipaggio vede solo se la protesta è accolta o respinta.
- **Gestisci cambi pilota**: per ogni gara una tabella per ogni cambio pilota (il numero dipende dagli stint della durata della gara), con Pit In e Pit Out di ogni vettura. La penalità si calcola da sola: i distacchi al Pit In e al Pit Out si misurano dalla stessa vettura, quella ferma per prima, e al Pit Out una vettura può guadagnare al massimo 2 secondi; il resto × 2,5, arrotondato al secondo per eccesso, è la penalità (es. Pit In a +1 s e Pit Out a −10 s: poteva arrivare a −1 s, 9 s × 2,5 = 22,5 → 23 s). Una penalità si può annullare lasciandola visibile. La **X** a lato di ogni riga ne svuota il contenuto (tempi, annullata e note).
  - I tempi si scrivono come si preferisce e, uscendo dalla casella, diventano sempre `HH:MM:SS.DDD`: valgono anche `HH.MM.SS.DDD`, `HH.MM.SS,DDD`, `HH:MM:SS,DDD`, `HHMMSS,DDD` e `HHMMSS.DDD` e, nei cambi pilota, le sole cifre lette da destra (`23` = 23 secondi, `445` = 4 minuti e 45, `13000` = 1 ora e 30) (lo stesso vale per il distacco dei ticket di disconnessione sul sito).

### Campanella, lingue e tema

- La **campanella** in alto mostra le notifiche non lette: ticket di disconnessione per il Direttore Gara, proteste in esame per i Commissari Sportivi. Il clic su una notifica la segna come letta e la apre. Il numero compare anche nel titolo della finestra e sull'icona dell'app nella barra delle applicazioni.
- Lingue: **italiano, inglese, francese e tedesco**. Di default la lingua del sistema; dalla tendina dell'icona utente si sceglie una lingua fissa.
- **Modalità notte**: dalla stessa tendina; di default segue il sistema.
- **Troppe richieste**: se dalla stessa rete arrivano troppe richieste in poco tempo, il server le ferma per un minuto e l'app mostra «Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.». I controlli periodici, come quello dei ticket, riprovano da soli al giro successivo.

## Il sito dei risultati

Si apre nel browser, nella lingua del browser (italiano, inglese, francese o tedesco) e con il tema del sistema.

- **Sessioni di gara**: l'elenco delle gare, comprese quelle inserite in anticipo, con gli stessi filtri dell'app (filtri e ordinamento restano nell'indirizzo, che si può condividere). La pagina di una gara mostra data, tracciato, durata e giri totali, poi quattro schede:
  - **Qualifiche**: l'ordine delle qualifiche con lo stesso aspetto della classifica, con i tempi Q1 e Q2.
  - **Gara** (la scheda iniziale): la classifica con vettura, giri, distacco e penalità (decisioni a tempo più cambi pilota, come nel referto). Per una gara non ancora disputata è vuota.
  - **Meteo**: il pattern meteo salvato in Crea pattern meteo, con la qualifica e una riga per stint; ogni slot mostra l'icona del meteo e il codice.
  - **Documentazione**: briefing pre-gara e referto di qualifica (non ancora disponibili) e **referto di gara**. Accanto a ogni documento ci sono "Visualizza" e il pulsante con l'icona per scaricare il PDF. "Visualizza" divide lo spazio: l'elenco si stringe a sinistra e a destra compare il PDF; aprendo un altro documento, il suo PDF prende il posto di quello aperto. Il referto è in italiano con il sito in italiano e in inglese con le altre lingue; la classifica ha nella colonna Leader la durata della gara per il primo e il distacco per gli altri, e le penalità comprendono in fondo quelle dei **cambi pilota** (una riga per vettura, con i secondi arrotondati per eccesso). Il referto è sempre aggiornato: dopo una penalità o una classifica modificata nell'app, la volta successiva che lo si apre mostra già i dati nuovi.
- **Accesso con Discord**: basta far parte del server Discord della lega. L'equipaggio si riconosce dal ruolo Discord che l'Organizzazione ha collegato alla sua scheda; se nessun ruolo del pilota è collegato, il sito dice di contattare l'Organizzazione. Discord chiede di autorizzare **Race Control – Sito**, l'applicazione del sito, diversa da quella dell'app.
- **Invia ticket di disconnessione** (quando la Direzione Gara ha aperto l'invio): posizione, distacco e giro della disconnessione. Il risultato arriva sulla pagina del ticket, che si aggiorna da sola. Al massimo 3 ticket in attesa a persona.
- **Invia protesta**: la gara, tra quelle dei campionati del proprio equipaggio con una finestra delle proteste aperta (qualifiche o gara: lo decide l'orario di invio, e il menu lo indica accanto alla gara); lo stint (solo per le proteste di gara), giro, curva, gli altri equipaggi coinvolti, una descrizione e, se si vuole, un video (MP4, WebM o MOV, fino a 100 MB) o un link YouTube. Il video si può aggiungere anche dopo, entro 24 ore dall'invio. I video caricati si cancellano dopo 30 giorni. Al massimo 10 proteste in 24 ore a persona.
- La **campanella del sito** avvisa quando un ticket ha il risultato o una protesta è stata decisa.
- **Troppe richieste**: oltre ai limiti per persona (3 ticket in attesa, 10 proteste in 24 ore) c'è un limite per rete. Se dalla stessa rete arrivano troppe richieste in poco tempo, accesso, ticket e proteste mostrano «Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.»: basta aspettare un minuto. Se succede durante il rinnovo automatico dell'accesso si resta entrati: basta riprovare l'azione dopo un minuto. Lo stesso vale se Discord o il server non rispondono per un momento: l'azione mostra un messaggio per riprovare più tardi e i dati scritti nel modulo restano. Se succede all'apertura del sito con l'accesso già scaduto, i dati di accesso restano nel browser e basta riaprire la pagina dopo un minuto. Anche il referto di gara, aperto troppe volte di seguito dalla stessa rete, mostra per un minuto una pagina con lo stesso messaggio, nella lingua del sito.

## Importare gli equipaggi da un file CSV

Dalla cartella `server`, il file esportato da Excel ("Salva come → CSV") sostituisce l'elenco online. Con `--dry-run` il comando mostra cosa cambierebbe senza scrivere nulla. Se anche una sola riga ha un problema non cambia niente, e ogni riga da correggere viene elencata con il motivo.

```bash
npm run crews:import -- percorso/equipaggi.csv --dry-run
```

- **Equipaggi**: nome e numero obbligatori; auto, campionato (uno di quelli creati nell'app, oppure "Nessuno") e colore facoltativi. Ogni riga aggiorna l'equipaggio con lo stesso numero, così le gare restano collegate. Il campionato della riga si aggiunge a quelli già salvati; "Nessuno" li toglie tutti.
- **Vetture** e **tracciati**: non si importano più da CSV: si aggiornano dall'app, in Gestisci vetture e Gestisci tracciati.

Le righe non più nel file vengono eliminate, tranne quelle ancora usate da un equipaggio o da una gara.

## Svuotare il database

Dalla cartella `server`, questo comando cancella **tutti i dati** online (equipaggi, gare, campionati, auto, piste, ticket, proteste, impostazioni) e lascia le tabelle vuote. Non si può annullare; i video delle proteste restano nel loro archivio finché non scadono.

```bash
npx wrangler d1 execute race-control --remote --file scripts/clear-all-data.sql
```

Dopo, vanno ricreati vetture (Gestisci vetture → Aggiorna dati), tracciati (Gestisci tracciati → Aggiorna dati) e campionati (dall'app).

## Installazione e pubblicazione

Per chi lavora sul codice: comandi, convenzioni e ambiente locale in `CLAUDE.md`; architettura in `docs/architettura.md`; decisioni in `docs/decisioni/`; procedura completa di rilascio e pubblicazione in `docs/rilascio.md`.

Servono Node ≥ 22.22 e, per l'app desktop, Rust (https://rustup.rs) con gli strumenti di compilazione del sistema.

App desktop, dalla cartella principale (l'indirizzo del server va in `.env.production`, alla voce `VITE_CREW_API_URL`):

```bash
npm install
```
```bash
npm run desktop:dev:online
```
```bash
npm run desktop:build
```

In sviluppo l'app si avvia in due modi (`npm run desktop:dev` da solo ricorda quali sono ed esce):
- `npm run desktop:dev:online`: server e dati **veri** su Cloudflare; in alto compare l'etichetta rossa «PRODUZIONE · dati reali»;
- `npm run desktop:dev:local`: server locale (`npm run server:dev` in un altro terminale, dati di esempio con `npm run seed:local`) e server Discord **di prova**; in alto compare «SERVER LOCALE». Gli ID del server Discord e dei ruoli di prova vanno in `server/.dev.vars` (vedi `server/.dev.vars.example`): se mancano, l'avvio si ferma. Dal file si leggono solo quegli ID, mai il token del bot.

Il sito in sviluppo: `npm run site:dev` (gare vere) oppure `npm run site:dev:local` (server locale su `http://127.0.0.1:8787`, oppure l'indirizzo in `LOCAL_SERVER_URL`).

Discord: servono due applicazioni nel Developer Portal (https://discord.com/developers/applications), entrambe con **Public Client** attivo (nessun client secret):
- quella dell'**app desktop**, con il reindirizzamento `http://127.0.0.1:47823/discord/callback` (ID in `src/config/discordConfig.ts` e `DISCORD_APPLICATION_ID` di `server/wrangler.jsonc`);
- quella del **sito**, con i reindirizzamenti `https://<indirizzo del sito>/accesso/discord` e, per lo sviluppo, `http://localhost:5174/accesso/discord` (ID in `shared/siteAuth.ts` e `DISCORD_SITE_APPLICATION_ID` di `server/wrangler.jsonc`).

Server e sito, dalla cartella `server`. Prima le migrazioni del database, poi la pubblicazione:

```bash
npm run db:migrate:remote
```
```bash
npm run deploy
```

Limiti di frequenza: il server conta le richieste per rete (indirizzo IP) a finestre di 60 secondi, con i binding `ratelimits` di `server/wrangler.jsonc`. Oltre la soglia risponde «troppe richieste» per un minuto. Le soglie lasciano margine per tre persone sulla stessa rete con due finestre ciascuna in uso intenso:

| Limite | Cosa conta | Soglia al minuto |
| --- | --- | --- |
| Rotte con token | ogni richiesta dell'app, profilo, ticket e proteste del sito | 1200 |
| Accesso al sito | inizio, rinnovo e fine dell'accesso | 10 |
| Referto PDF | ogni apertura del referto di gara | 20 |
| Verifiche verso Discord | solo gli accessi che il server non ha già verificato da poco | 60 |

Elenco delle gare, pagina di una gara, stato dell'invio dei ticket e `/health` non hanno limiti. Se Cloudflare non conta (binding assente o in errore) la richiesta passa.

Referti di gara: il server salva ogni referto PDF già generato nel bucket R2 `race-control-reports` (binding `RACE_REPORTS`), con un nome legato ai dati della gara. Quando cambiano penalità, risultati o equipaggi, il referto si rigenera da solo; le copie vecchie restano nel bucket finché la regola di scadenza non le cancella. Se il bucket manca o non risponde, il referto si genera a ogni apertura come prima. Da fare una volta, prima della pubblicazione che introduce il bucket, dalla cartella `server` (agiscono online):

```bash
npx wrangler r2 bucket create race-control-reports
```
```bash
npx wrangler r2 bucket lifecycle add race-control-reports scadenza-referti --expire-days 30
```

In alternativa, dalla dashboard di Cloudflare: R2 → `race-control-reports` → Settings → Object lifecycle rules, «elimina dopo 30 giorni». Se cambia la grafica del referto (`server/src/reports/raceReportPdf.ts`), va aumentato `REPORT_LAYOUT_VERSION` in `server/src/reports/raceReportCache.ts`, altrimenti resterebbero servite le copie con la grafica vecchia: lo ricorda un test.

Controlli prima di pubblicare, dalla cartella principale (lint, tipi e test di app, sito, server e `shared/`):

```bash
npm run check
```

### Rilasciare una nuova versione dell'app (Windows, con aggiornamento automatico)

Mentre sviluppi basta `npm run desktop:dev:local` (o `desktop:dev:online`): le modifiche all'interfaccia compaiono subito nell'app aperta, senza ricompilare. Per distribuire non serve compilare sul proprio PC: lo fa GitHub.

All'avvio l'app installata controlla se su GitHub c'è una versione più recente. Se c'è, la scarica e la installa senza chiedere, mostrando una barra con la percentuale, poi si riavvia aggiornata. Senza rete, o se qualcosa va storto, si apre normalmente. Gli aggiornamenti sono firmati: l'app installa solo quelli firmati con la chiave del progetto.

**Da fare una volta sola**

1. Crea la coppia di chiavi di firma sul tuo PC (scegli una password e conservala; il file va fuori dalla cartella del progetto):
```bash
npx tauri signer generate -w ~/.tauri/race-control.key
```
2. Copia la **chiave pubblica** (il contenuto di `~/.tauri/race-control.key.pub`) in `src-tauri/tauri.conf.json`, al posto di `INSERIRE_QUI_LA_CHIAVE_PUBBLICA` in `plugins.updater.pubkey`, e fai commit.
3. Su GitHub:
   - Settings → Environments → `firma-rilascio`, con approvazione obbligatoria e solo tag `v*` e branch `main`. Secrets: `TAURI_SIGNING_PRIVATE_KEY` con il contenuto di `~/.tauri/race-control.key` (la chiave privata) e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` con la sua password. Non come segreti di repository;
   - Settings → Secrets and variables → Actions → **Variables**: `VITE_CREW_API_URL` con l'indirizzo del server su Cloudflare.
4. Salva chiave privata e password in un gestore di password, poi togli il file dal PC.

La chiave privata non va mai nel repository né condivisa: chi la perde non può più pubblicare aggiornamenti per le app già installate (bisognerebbe reinstallarle a mano). Impostazioni complete (Tag ruleset compreso) in `docs/rilascio.md`.

**A ogni nuova versione** (procedura completa in `docs/rilascio.md`)

1. Aumenta `version` in `package.json` e `package-lock.json` (es. `npm version 1.1.0 --no-git-tag-version`), poi PR verso `main` e merge.
2. Dal tuo PC, su `main` aggiornato, pubblica il tag con lo stesso numero:
```bash
git checkout main
```
```bash
git pull
```
```bash
git tag v1.1.0
```
```bash
git push origin v1.1.0
```
3. GitHub (Actions → "Installer desktop") esegue la CI, controlla tag e versione e compila l'installer per Windows. Poi il job di firma aspetta la tua approvazione («Review deployments»): controlla che evento e tag siano quelli appena creati e approva. Solo allora firma l'installer e pubblica la release con il file `latest.json`. Dal prossimo avvio le app installate si aggiornano da sole; per i nuovi utenti l'installer `.exe` è nella pagina delle release.

Gli installer non hanno un certificato di firma di Windows: al primo download Windows SmartScreen mostra un avviso ("Esegui comunque"). Gli aggiornamenti automatici funzionano lo stesso.
