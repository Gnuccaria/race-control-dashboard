import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMyTicketCrew } from '../api/disconnectionTickets';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../auth/siteAuthStore';
import { Component } from './DisconnectionTicketPage';

/** Store dell'accesso simulato, entrato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella la pagina farebbe uscire. */
vi.mock('../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
  signInWithDiscord: vi.fn(),
  useSiteAuth: () => ({ status: 'signed-in', profile: { id: '42', username: 'pilota', displayName: 'Pilota', avatarUrl: null } }),
}));

vi.mock('../api/disconnectionTickets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/disconnectionTickets')>()),
  fetchMyTicketCrew: vi.fn(),
}));
// Lista dei ticket e apertura dell'invio hanno letture proprie: qui non servono.
vi.mock('../components/MyTicketList/MyTicketList', () => ({ MyTicketList: () => null }));
vi.mock('../tickets/useTicketAvailability', () => ({ useTicketAvailability: () => true }));

const renderPage = () => render(<RouterProvider router={createMemoryRouter([{ path: '/ticket-disconnessione', Component }], { initialEntries: ['/ticket-disconnessione'] })} />);
const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('pagina Ticket: lettura dell\'equipaggio', () => {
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
    expect(fetchMyTicketCrew).not.toHaveBeenCalled();
  });

  it('token pronto: legge l\'equipaggio con quel token e lo mostra', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(fetchMyTicketCrew).mockResolvedValue({ isSuccess: true, value: { id: 1, number: 16, name: 'Vez Team Lime', championships: [] } });
    renderPage();
    expect(await screen.findByDisplayValue('#16 Vez Team Lime')).toBeInTheDocument();
    expect(fetchMyTicketCrew).toHaveBeenCalledWith('site-token');
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('nessun ruolo collegato a un equipaggio: dice di contattare l\'Organizzazione', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(fetchMyTicketCrew).mockResolvedValue({ isSuccess: false, problem: 'no-crew-role' });
    renderPage();
    expect(
      await screen.findByText('Nessun tuo ruolo Discord è collegato a un equipaggio: contatta l\'Organizzazione per farlo collegare.'),
    ).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('accesso finito (signed-out): fa uscire', async () => {
    tokenResult({ status: 'signed-out' });
    renderPage();
    await vi.waitFor(() => expect(endExpiredSiteSession).toHaveBeenCalledTimes(1));
    expect(fetchMyTicketCrew).not.toHaveBeenCalled();
  });
});
