import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceAuthSessionForTests } from '@/features/auth/authSessionStore';
import { MESSAGES_BY_LOCALE } from '@/i18n/messages';
import { TEST_USER } from '@/test/renderWithRouter';
import { requestServerApi } from './serverApi';
import { serverErrorText } from './serverErrorText';

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));

/** Testo della spec (criterio 10), uguale per app e sito. In francese spazio fine insecabile prima dei due punti. */
const TOO_MANY_REQUESTS_TEXT = {
  it: 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.',
  en: 'Too many requests from this network in a short time: wait a minute and try again.',
  fr: 'Trop de requêtes en peu de temps depuis ce réseau : attendez une minute et réessayez.',
  de: 'Zu viele Anfragen aus diesem Netzwerk in kurzer Zeit: Warte eine Minute und versuche es erneut.',
} as const;

describe('troppe richieste (too-many-requests)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    replaceAuthSessionForTests({ status: 'signed-in', user: TEST_USER }, { accessToken: 'token', refreshToken: 'refresh' });
  });

  it('app: il codice porta al suo messaggio, non a «errore imprevisto»', async () => {
    vi.mocked(tauriFetch).mockResolvedValue(Response.json({ error: { code: 'too-many-requests' } }, { status: 429, headers: { 'Retry-After': '60' } }));
    const result = await requestServerApi({ method: 'GET', path: '/crews' }, (body) => body);
    expect(result).toEqual({ isSuccess: false, errorKind: 'too-many-requests' });
    expect(serverErrorText(MESSAGES_BY_LOCALE.it, 'too-many-requests')).toBe(TOO_MANY_REQUESTS_TEXT.it);
  });

  it.each(Object.entries(TOO_MANY_REQUESTS_TEXT))('%s: stesso testo nell\'app e nelle sezioni del sito', (locale, text) => {
    const messages = MESSAGES_BY_LOCALE[locale as keyof typeof TOO_MANY_REQUESTS_TEXT];
    expect(messages.serverErrors['too-many-requests']).toBe(text);
    expect(messages.site.account.errors['too-many-requests']).toBe(text);
    expect(messages.site.disconnectionTicket.form.errors['too-many-requests']).toBe(text);
    expect(messages.site.disconnectionTicket.form.crewProblems['too-many-requests']).toBe(text);
    expect(messages.site.protest.form.errors['too-many-requests']).toBe(text);
  });
});
