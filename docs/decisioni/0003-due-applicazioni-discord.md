# 0003 · Due applicazioni Discord e controllo dell'applicazione del token

Stato: in vigore.

## Decisione
- App desktop e sito usano due applicazioni Discord separate: app `1570595596836937748`, sito `1575983133726089216` (`DISCORD_APPLICATION_ID` e `DISCORD_SITE_APPLICATION_ID` in `server/wrangler.jsonc`).
- Il server, prima di fidarsi di un token, chiede a Discord `/oauth2/@me` per quale applicazione e con quali scope è stato emesso, e accetta solo i token delle proprie applicazioni, ognuno per la sua parte (`server/src/discord/tokenApplication.ts`).

## Perché
- Senza il controllo varrebbe qualunque token Discord con lo scope `identify`, anche emesso da un'altra applicazione: chi ottiene un token di un ufficiale (per esempio con un'app Discord sua a cui l'ufficiale ha dato l'accesso) potrebbe usarlo qui con i ruoli di quell'utente.
- Con due applicazioni l'accesso fatto sul sito, dove entra qualunque membro della lega, non apre l'app degli ufficiali, e viceversa. Discord mostra all'utente il nome dell'applicazione giusta («Race Control – Sito» sul sito).

## Alternative scartate
- Una sola applicazione per app e sito: un token del sito varrebbe anche per le API dell'app.
- Fidarsi del solo `/users/@me`: non dice per quale applicazione è stato emesso il token.

## Conseguenze
- Una chiamata in più a Discord per verificare il token; i rinvii per il limite di frequenza sono gestiti in `server/src/discord/discordRateLimit.ts`.
- Gli ID delle applicazioni compaiono in tre posti (`server/wrangler.jsonc`, `src/config/discordConfig.ts`, `shared/siteAuth.ts`) e devono restare uguali.
