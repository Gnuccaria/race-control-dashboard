import { SITE_DISCORD_APPLICATION_ID, SITE_DISCORD_CALLBACK_PATH, SITE_DISCORD_SCOPES, type SiteSession, type SiteUserProfile } from '@shared/siteAuth';
import { useSyncExternalStore } from 'react';
import { createPkcePair, createRandomToken } from '@/features/auth/model/pkce';
import { internalReturnPath } from './internalReturnPath';
import { endSiteSession, fetchSiteProfile, refreshSiteSession, type SiteSignInErrorCode, startSiteSession } from './siteAuthApi';

/**
 * Accesso con Discord nel sito. Basta far parte del server Discord della lega (lo controlla il server).
 * I token restano in questo browser (localStorage) finché non si esce; il profilo si rilegge dal server a ogni
 * apertura, così chi lascia il server Discord perde l'accesso.
 */

export type SiteAuthState =
  | { readonly status: 'checking' }
  | { readonly status: 'signed-out'; readonly errorCode?: SiteSignInErrorCode }
  | { readonly status: 'signed-in'; readonly profile: SiteUserProfile };

interface StoredTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
}

/** Dati del tentativo di accesso in corso, tenuti nella scheda fino al ritorno da Discord. */
interface PendingSignIn {
  readonly state: string;
  readonly codeVerifier: string;
  readonly returnTo: string;
}

const TOKENS_STORAGE_KEY = 'race-control-site-discord-tokens';
const PENDING_STORAGE_KEY = 'race-control-site-discord-pending';
/** Si rinnova il token quando manca meno di un giorno alla scadenza. */
const REFRESH_MARGIN_MS = 24 * 60 * 60 * 1000;

let state: SiteAuthState = { status: 'checking' };
const listeners = new Set<() => void>();

function setState(nextState: SiteAuthState) {
  state = nextState;
  for (const listener of listeners) listener();
}

function readStorage<Value>(storage: Storage, key: string): Value | null {
  try {
    const text = storage.getItem(key);
    return text ? (JSON.parse(text) as Value) : null;
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage, key: string, value: unknown) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch {
    // Archiviazione non disponibile (es. navigazione privata molto restrittiva): l'accesso dura finché la pagina è aperta.
  }
}

const redirectUri = () => `${window.location.origin}${SITE_DISCORD_CALLBACK_PATH}`;

function saveSession(session: SiteSession) {
  writeStorage(localStorage, TOKENS_STORAGE_KEY, {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  } satisfies StoredTokens);
  setState({ status: 'signed-in', profile: session.profile });
}

function forgetSession(errorCode?: SiteSignInErrorCode) {
  writeStorage(localStorage, TOKENS_STORAGE_KEY, null);
  setState(errorCode ? { status: 'signed-out', errorCode } : { status: 'signed-out' });
}

/** Nome del blocco del browser (Web Locks) che tiene un solo rinnovo alla volta fra tutte le schede del sito. */
const REFRESH_LOCK_NAME = 'race-control-site-discord-refresh';
/** Tempo massimo della richiesta di rinnovo: oltre, si interrompe e il blocco si libera per le altre schede. */
const REFRESH_REQUEST_TIMEOUT_MS = 15_000;

/** Dopo un rinnovo passeggero non riuscito questa scheda non ne avvia un altro per un minuto (quanto il limite di frequenza). */
const TRANSIENT_RENEWAL_PAUSE_MS = 60_000;

/**
 * Esito di un rinnovo, uguale per tutte le richieste che lo aspettano:
 * - renewed: token nuovi salvati e profilo aggiornato;
 * - renewed-elsewhere: un'altra scheda aveva già rinnovato, si usano i suoi token (il profilo non c'è);
 * - rejected: rinnovo rifiutato o token non più salvati; token cancellati e stato già «uscito»;
 * - transient: problema passeggero (Discord o server non disponibili, troppe richieste, tempo scaduto);
 *   token e stato non cambiano.
 */
type RenewalOutcome =
  | { readonly kind: 'renewed'; readonly tokens: StoredTokens }
  | { readonly kind: 'renewed-elsewhere'; readonly tokens: StoredTokens }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'transient'; readonly errorCode: SiteSignInErrorCode };

/** Pausa dopo l'ultimo rinnovo passeggero: fino a quando dura e con quale errore era finito. */
let transientPause: { readonly until: number; readonly errorCode: SiteSignInErrorCode } | null = null;

/** Chiede il rinnovo al server con il tempo massimo; applica l'esito (token e stato) prima di restituirlo. */
async function requestRenewal(tokens: StoredTokens): Promise<RenewalOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REFRESH_REQUEST_TIMEOUT_MS);
  try {
    const refreshed = await refreshSiteSession(tokens.refreshToken, controller.signal);
    if (refreshed.isSuccess) {
      transientPause = null;
      saveSession(refreshed.value);
      const { accessToken, refreshToken, expiresAt } = refreshed.value;
      return { kind: 'renewed', tokens: { accessToken, refreshToken, expiresAt } };
    }
    if (refreshed.errorCode === 'invalid-grant' || refreshed.errorCode === 'invalid-request') {
      forgetSession();
      return { kind: 'rejected' };
    }
    if (refreshed.errorCode === 'not-guild-member') {
      forgetSession('not-guild-member');
      return { kind: 'rejected' };
    }
    // Ogni altro errore è passeggero: token e stato restano, si riprova alla prossima richiesta dopo la pausa.
    transientPause = { until: Date.now() + TRANSIENT_RENEWAL_PAUSE_MS, errorCode: refreshed.errorCode };
    return { kind: 'transient', errorCode: refreshed.errorCode };
  } finally {
    clearTimeout(timeout);
  }
}

/** Dentro il blocco: si rileggono i token, perché un'altra scheda può averli già rinnovati o cancellati. */
async function renewIfStillNeeded(tokens: StoredTokens): Promise<RenewalOutcome> {
  const storedTokens = readStorage<StoredTokens>(localStorage, TOKENS_STORAGE_KEY);
  if (!storedTokens) {
    forgetSession();
    return { kind: 'rejected' };
  }
  if (storedTokens.refreshToken !== tokens.refreshToken) return { kind: 'renewed-elsewhere', tokens: storedTokens };
  return requestRenewal(tokens);
}

/** Rinnovo con il blocco del browser, se c'è; senza (browser vecchi o blocco rifiutato) vale solo la promessa della scheda. */
async function renewWithLock(tokens: StoredTokens): Promise<RenewalOutcome> {
  if (!navigator.locks) return renewIfStillNeeded(tokens);
  let hasStarted = false;
  try {
    return await navigator.locks.request(REFRESH_LOCK_NAME, () => {
      hasStarted = true;
      return renewIfStillNeeded(tokens);
    });
  } catch (lockError) {
    // Un errore dopo l'inizio non si ripete senza blocco: si rinnoverebbe due volte.
    if (hasStarted) throw lockError;
    console.warn('Blocco del rinnovo non disponibile: rinnovo solo in questa scheda', lockError);
    return renewIfStillNeeded(tokens);
  }
}

let renewal: Promise<RenewalOutcome> | null = null;

/**
 * Un solo rinnovo alla volta: chi arriva mentre è in corso aspetta lo stesso esito.
 * Durante la pausa dopo un rinnovo passeggero non si chiama il server: l'esito resta quello passeggero.
 */
function renewSession(tokens: StoredTokens): Promise<RenewalOutcome> {
  if (renewal) return renewal;
  if (transientPause && Date.now() < transientPause.until) return Promise.resolve({ kind: 'transient', errorCode: transientPause.errorCode });
  renewal = renewWithLock(tokens).finally(() => {
    renewal = null;
  });
  return renewal;
}

/** Token di accesso non ancora scaduto: si può usare anche se il rinnovo non è riuscito. */
const isAccessTokenValid = (tokens: StoredTokens) => tokens.expiresAt > Date.now();

/** Attese prima di riprovare se Discord o il server non rispondono per un momento (es. troppe richieste di fila). */
const RESTORE_RETRY_DELAYS_MS = [1500, 4000];

/**
 * Profilo all'apertura: un errore passeggero non deve far sembrare uscito chi ha ancora i token validi.
 * Con too-many-requests non si riprova: il limite dura un minuto, e altri tentativi aggiungerebbero solo richieste.
 */
async function fetchProfileWithRetry(accessToken: string): ReturnType<typeof fetchSiteProfile> {
  let profile = await fetchSiteProfile(accessToken);
  for (const delayMs of RESTORE_RETRY_DELAYS_MS) {
    if (profile.isSuccess || profile.errorCode === 'invalid-grant' || profile.errorCode === 'not-guild-member' || profile.errorCode === 'too-many-requests') break;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    profile = await fetchSiteProfile(accessToken);
  }
  return profile;
}

/** All'apertura del sito: riprende l'accesso salvato, se c'è. */
export async function restoreSiteSession(): Promise<void> {
  if (window.location.pathname === SITE_DISCORD_CALLBACK_PATH) return; // ci pensa la pagina di ritorno
  const tokens = readStorage<StoredTokens>(localStorage, TOKENS_STORAGE_KEY);
  if (!tokens) {
    setState({ status: 'signed-out' });
    return;
  }
  if (tokens.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
    await restoreWithRenewal(tokens);
    return;
  }
  const profile = await fetchProfileWithRetry(tokens.accessToken);
  if (profile.isSuccess) setState({ status: 'signed-in', profile: profile.value });
  else if (profile.errorCode === 'invalid-grant') await restoreWithRenewal(tokens, { isAccessTokenRejected: true });
  else if (profile.errorCode === 'not-guild-member') forgetSession('not-guild-member');
  else setState({ status: 'signed-out', errorCode: profile.errorCode });
}

/**
 * Rinnovo all'apertura. Se un'altra scheda aveva già rinnovato, si rilegge il profilo con i suoi token.
 * Con un problema passeggero e il token di accesso ancora valido (e non appena rifiutato dal server) si rilegge il
 * profilo con quello: si entra, e il rinnovo si riprova alla prima richiesta dopo la pausa.
 */
async function restoreWithRenewal(tokens: StoredTokens, { isAccessTokenRejected = false } = {}) {
  const outcome = await renewSession(tokens);
  if (outcome.kind === 'renewed-elsewhere') {
    // Token appena rinnovati ma rifiutati, o profilo non disponibile: i token restano, si riprova alla prossima apertura.
    await restoreProfile(outcome.tokens.accessToken, (profileErrorCode) => profileErrorCode);
    return;
  }
  if (outcome.kind !== 'transient') return;
  if (isAccessTokenRejected || !isAccessTokenValid(tokens)) {
    setState({ status: 'signed-out', errorCode: outcome.errorCode });
    return;
  }
  // Se neppure il profilo arriva, si mostra il problema del rinnovo, che è quello da risolvere.
  await restoreProfile(tokens.accessToken, () => outcome.errorCode);
}

/** Rilegge il profilo ed entra; non più nel server Discord → token cancellati; altrimenti uscito con l'errore scelto, token conservati. */
async function restoreProfile(accessToken: string, errorCodeOnFailure: (profileErrorCode: SiteSignInErrorCode) => SiteSignInErrorCode) {
  const profile = await fetchProfileWithRetry(accessToken);
  if (profile.isSuccess) setState({ status: 'signed-in', profile: profile.value });
  else if (profile.errorCode === 'not-guild-member') forgetSession('not-guild-member');
  else setState({ status: 'signed-out', errorCode: errorCodeOnFailure(profile.errorCode) });
}

/** Porta alla pagina di autorizzazione di Discord; al ritorno si torna a returnTo (di solito la pagina attuale). */
export async function signInWithDiscord(returnTo = `${window.location.pathname}${window.location.search}`): Promise<void> {
  const { codeVerifier, codeChallenge } = await createPkcePair();
  const pendingSignIn: PendingSignIn = { state: createRandomToken(), codeVerifier, returnTo };
  writeStorage(sessionStorage, PENDING_STORAGE_KEY, pendingSignIn);
  const authorizeParameters = new URLSearchParams({
    client_id: SITE_DISCORD_APPLICATION_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SITE_DISCORD_SCOPES.join(' '),
    state: pendingSignIn.state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'none',
  });
  window.location.assign(`https://discord.com/oauth2/authorize?${authorizeParameters.toString()}`);
}

/** Pagina di ritorno da Discord: completa l'accesso e dice dove tornare (o l'errore). */
export type SignInCompletion = { readonly isSuccess: true; readonly returnTo: string } | { readonly isSuccess: false; readonly errorCode: SiteSignInErrorCode | 'access-denied' };

let completion: Promise<SignInCompletion> | null = null;

export function completeSignIn(searchParams: URLSearchParams): Promise<SignInCompletion> {
  // Una sola volta per pagina (in sviluppo React esegue due volte gli effetti; il codice vale una volta sola).
  completion ??= (async () => {
    const pendingSignIn = readStorage<PendingSignIn>(sessionStorage, PENDING_STORAGE_KEY);
    writeStorage(sessionStorage, PENDING_STORAGE_KEY, null);
    if (searchParams.get('error') === 'access_denied') {
      setState({ status: 'signed-out' });
      return { isSuccess: false, errorCode: 'access-denied' };
    }
    const code = searchParams.get('code');
    if (!pendingSignIn || !code || searchParams.get('state') !== pendingSignIn.state) {
      setState({ status: 'signed-out' });
      return { isSuccess: false, errorCode: 'invalid-request' };
    }
    const session = await startSiteSession(code, pendingSignIn.codeVerifier, redirectUri());
    if (!session.isSuccess) {
      setState({ status: 'signed-out', errorCode: session.errorCode });
      return { isSuccess: false, errorCode: session.errorCode };
    }
    saveSession(session.value);
    return { isSuccess: true, returnTo: internalReturnPath(pendingSignIn.returnTo, window.location.origin) };
  })();
  return completion;
}

/** Esce: dimentica i token in questo browser e li revoca su Discord. */
export async function signOutOfSite(): Promise<void> {
  const tokens = readStorage<StoredTokens>(localStorage, TOKENS_STORAGE_KEY);
  forgetSession();
  if (tokens) await endSiteSession(tokens.refreshToken);
}

/** Margine per le richieste: un token che scade entro 5 minuti si rinnova prima di usarlo. */
const REQUEST_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/**
 * Token per una richiesta che lo richiede:
 * - ready: token da usare (rinnovato se stava per scadere, o il vecchio ancora valido se il rinnovo non è riuscito per un momento);
 * - signed-out: non si è entrati, mancano i token o il rinnovo è stato rifiutato;
 * - unavailable: rinnovo non riuscito per un momento e token già scaduto; si resta entrati e si riprova più tardi.
 */
export type SiteAccessTokenResult =
  | { readonly status: 'ready'; readonly accessToken: string }
  | { readonly status: 'signed-out' }
  | { readonly status: 'unavailable'; readonly problem: 'too-many-requests' | 'unavailable' };

const SIGNED_OUT: SiteAccessTokenResult = { status: 'signed-out' };
const ready = (accessToken: string): SiteAccessTokenResult => ({ status: 'ready', accessToken });

/** Token per le richieste che lo richiedono, rinnovato se scade entro 5 minuti; non cambia lo stato per un problema passeggero. */
export async function getSiteAccessToken(): Promise<SiteAccessTokenResult> {
  if (state.status !== 'signed-in') return SIGNED_OUT;
  const tokens = readStorage<StoredTokens>(localStorage, TOKENS_STORAGE_KEY);
  if (!tokens) return SIGNED_OUT;
  if (tokens.expiresAt - Date.now() > REQUEST_REFRESH_MARGIN_MS) return ready(tokens.accessToken);
  const outcome = await renewSession(tokens);
  // Uscito mentre si aspettava il rinnovo (in questa scheda): niente token, neppure il vecchio.
  if (state.status !== 'signed-in') return SIGNED_OUT;
  switch (outcome.kind) {
    case 'renewed':
    case 'renewed-elsewhere':
      return ready(outcome.tokens.accessToken);
    case 'rejected':
      return SIGNED_OUT;
    case 'transient':
      if (isAccessTokenValid(tokens)) return ready(tokens.accessToken);
      return { status: 'unavailable', problem: outcome.errorCode === 'too-many-requests' ? 'too-many-requests' : 'unavailable' };
  }
}

/** Come getSiteAccessToken, ma solo il token (null se non è pronto); per chi con null non fa uscire (notifiche, video, dettaglio del ticket). */
export async function getFreshSiteAccessToken(): Promise<string | null> {
  const result = await getSiteAccessToken();
  return result.status === 'ready' ? result.accessToken : null;
}

/** Il server ha rifiutato il token (scaduto o revocato): si esce e si chiede di accedere di nuovo. */
export function endExpiredSiteSession() {
  forgetSession('invalid-grant');
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSiteAuth = (): SiteAuthState => useSyncExternalStore(subscribe, () => state);
