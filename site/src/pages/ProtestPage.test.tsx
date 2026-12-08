import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMyProtests, fetchProtestForm } from '../api/protests';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../auth/siteAuthStore';
import { Component } from './ProtestPage';

/** Store dell'accesso simulato, entrato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella la pagina farebbe uscire. */
vi.mock('../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
  signInWithDiscord: vi.fn(),
  useSiteAuth: () => ({ status: 'signed-in', profile: { id: '42', username: 'pilota', displayName: 'Pilota', avatarUrl: null } }),
}));

vi.mock('../api/protests', () => ({ fetchProtestForm: vi.fn(), fetchMyProtests: vi.fn(), submitProtest: vi.fn(), uploadProtestVideo: vi.fn() }));

const renderPage = () => render(<RouterProvider router={createMemoryRouter([{ path: '/protesta', Component }], { initialEntries: ['/protesta'] })} />);
const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('pagina Protesta: lettura dell\'equipaggio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['unavailable', 'Impossibile leggere il tuo equipaggio: riprova tra poco.'],
    ['too-many-requests', 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.'],
  ] as const)('rinnovo non riuscito per un momento (%s): problema del caricamento, senza uscire', async (problem, message) => {
    tokenResult({ status: 'unavailable', problem });
    renderPage();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
    expect(fetchProtestForm).not.toHaveBeenCalled();
    expect(fetchMyProtests).not.toHaveBeenCalled();
  });

  it('token pronto: legge modulo e proteste con quel token e mostra l\'equipaggio', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(fetchProtestForm).mockResolvedValue({ isSuccess: true, value: { crew: { id: 1, number: 16, name: 'Vez Team Lime', championships: [] }, races: [], otherCrews: [] } });
    vi.mocked(fetchMyProtests).mockResolvedValue({ isSuccess: true, value: [] });
    renderPage();
    expect(await screen.findByDisplayValue('#16 Vez Team Lime')).toBeInTheDocument();
    expect(fetchProtestForm).toHaveBeenCalledWith('site-token');
    expect(fetchMyProtests).toHaveBeenCalledWith('site-token');
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('accesso finito (signed-out): fa uscire', async () => {
    tokenResult({ status: 'signed-out' });
    renderPage();
    await vi.waitFor(() => expect(endExpiredSiteSession).toHaveBeenCalledTimes(1));
    expect(fetchProtestForm).not.toHaveBeenCalled();
  });
});
