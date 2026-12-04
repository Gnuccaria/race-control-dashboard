# 0004 · PKCE senza client secret e token di rinnovo nel portachiavi

Stato: in vigore.

## Decisione
- Entrambe le applicazioni Discord sono client pubblici («Public Client» attivo) e usano il flusso con PKCE, senza client secret.
- L'app desktop riceve il ritorno dell'accesso su `http://127.0.0.1:47823/discord/callback` (`src-tauri/src/discord_oauth_redirect.rs`).
- Con «Ricorda l'accesso», l'app conserva solo il token di rinnovo, nel portachiavi del sistema operativo (`src-tauri/src/session_vault.rs`: Gestione credenziali su Windows, Portachiavi su macOS, Secret Service su Linux). A ogni avvio il ruolo si ricontrolla.

## Perché
- Un client secret dentro un'app installata o in un sito si può estrarre: non sarebbe segreto. PKCE protegge lo scambio del codice senza bisogno di un segreto.
- Il portachiavi del sistema è cifrato e legato all'utente del computer; un file o il `localStorage` della finestra no.

## Alternative scartate
- Client confidenziale con il secret nel server che fa da intermediario: un segreto in più da custodire e un passaggio in più per ogni accesso.
- Token salvati in un file o nel `localStorage`: leggibili da chiunque abbia accesso ai file dell'utente.

## Conseguenze
- Il reindirizzamento locale usa `127.0.0.1`, non `localhost` (su Windows `localhost` può essere IPv6), e va registrato nel Developer Portal.
- Senza «Ricorda l'accesso» non si conserva nulla: a ogni avvio si rientra con Discord.
