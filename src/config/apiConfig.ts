/**
 * Indirizzo del server, da VITE_CREW_API_URL (vedi vite.config.ts): quello su Cloudflare Workers di
 * .env.production per l'installer e `desktop:dev:online`, http://127.0.0.1:8787 per `desktop:dev:local`.
 */
export const CREW_API_URL = (import.meta.env.VITE_CREW_API_URL ?? '').replace(/\/$/, '');
