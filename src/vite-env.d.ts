/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Indirizzo del server degli equipaggi (vedi .env.example). */
  readonly VITE_CREW_API_URL?: string;
  /** Solo per il sito dei risultati: server da cui leggere le API pubbliche (di default lo stesso indirizzo del sito). */
  readonly VITE_PUBLIC_API_URL?: string;
  /** Server a cui è collegata l'app in sviluppo: `local` (desktop:dev:local) o `online` (desktop:dev:online). Vedi src/config/appServerMode.ts. */
  readonly VITE_APP_SERVER?: 'local' | 'online';
  /** ID del server Discord e dei ruoli (di prova in desktop:dev:local); senza, quelli del server vero. */
  readonly VITE_DISCORD_GUILD_ID?: string;
  readonly VITE_DISCORD_ORGANIZATION_ROLE_ID?: string;
  readonly VITE_DISCORD_RACE_CONTROL_ROLE_ID?: string;
  readonly VITE_DISCORD_STEWARDS_ROLE_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
