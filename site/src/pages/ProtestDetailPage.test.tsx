import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMyProtest } from '../api/protests';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../auth/siteAuthStore';
import { Component } from './ProtestDetailPage';

/** Store dell'accesso simulato, entrato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella la pagina farebbe uscire. */
vi.mock('../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
  signInWithDiscord: vi.fn(),
  useSiteAuth: () => ({ status: 'signed-in', profile: { id: '42', username: 'pilota', displayName: 'Pilota', avatarUrl: null } }),
}));

vi.mock('../api/protests', () => ({ fetchMyProtest: vi.fn(), addProtestYoutube: vi.fn(), fetchProtestVideoBlob: vi.fn(), uploadProtestVideo: vi.fn() }));

const renderPage = () => render(<RouterProvider router={createMemoryRouter([{ path: '/proteste/:protestId', Component }], { initialEntries: ['/proteste/9'] })} />);
const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('dettaglio della protesta: token per la lettura', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rinnovo non riuscito per un momento: come gli altri errori passeggeri («non trovata»), senza uscire', async () => {
    tokenResult({ status: 'unavailable', problem: 'unavailable' });
    renderPage();
    expect(await screen.findByText('Protesta non trovata')).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
    expect(fetchMyProtest).not.toHaveBeenCalled();
  });

  it('token pronto: legge la protesta con quel token', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(fetchMyProtest).mockResolvedValue({ isSuccess: false, problem: 'not-found' });
    renderPage();
    expect(await screen.findByText('Protesta non trovata')).toBeInTheDocument();
    expect(fetchMyProtest).toHaveBeenCalledWith('site-token', 9);
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('accesso finito (signed-out): fa uscire', async () => {
    tokenResult({ status: 'signed-out' });
    renderPage();
    await vi.waitFor(() => expect(endExpiredSiteSession).toHaveBeenCalledTimes(1));
    expect(fetchMyProtest).not.toHaveBeenCalled();
  });
});
