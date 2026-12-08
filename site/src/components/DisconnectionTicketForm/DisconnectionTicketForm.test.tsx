import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitDisconnectionTicket } from '../../api/disconnectionTickets';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../../auth/siteAuthStore';
import { DisconnectionTicketForm } from './DisconnectionTicketForm';

/** Store dell'accesso simulato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella il componente farebbe uscire. */
vi.mock('../../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
}));

vi.mock('../../api/disconnectionTickets', () => ({ submitDisconnectionTicket: vi.fn() }));

const CREW = { id: 1, number: 16, name: 'Vez Team Lime', championships: ['Cool1 FIE Championship'] };

async function fillAndSend() {
  const user = userEvent.setup();
  const onSent = vi.fn();
  render(<DisconnectionTicketForm crewState={{ status: 'ready', crew: CREW }} onSent={onSent} />);
  await user.type(screen.getByLabelText('Posizione'), '3');
  await user.type(screen.getByLabelText('Distacco da P1'), '83,5');
  await user.type(screen.getByLabelText('Giro della disconnessione'), '12');
  await user.click(screen.getByRole('button', { name: 'Invia ticket' }));
  await user.click(await screen.findByRole('button', { name: 'Conferma' }));
  return { user, onSent };
}

const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('modulo del ticket: token per l\'invio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['unavailable', 'Invio non riuscito: riprova tra poco.'],
    ['too-many-requests', 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.'],
  ] as const)('rinnovo non riuscito per un momento (%s): mostra l\'errore, non fa uscire e i campi restano', async (problem, message) => {
    tokenResult({ status: 'unavailable', problem });
    await fillAndSend();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
    expect(submitDisconnectionTicket).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Posizione')).toHaveValue('3');
    expect(screen.getByLabelText('Giro della disconnessione')).toHaveValue('12');
    expect(screen.getByRole('button', { name: 'Invia ticket' })).toBeEnabled();
  });

  it('dopo un rinnovo non riuscito per un momento, riprovando l\'invio riesce', async () => {
    tokenResult({ status: 'unavailable', problem: 'unavailable' });
    const { user, onSent } = await fillAndSend();
    await screen.findByText('Invio non riuscito: riprova tra poco.');
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(submitDisconnectionTicket).mockResolvedValue({ isSuccess: true, value: 7 });
    await user.click(screen.getByRole('button', { name: 'Invia ticket' }));
    await user.click(await screen.findByRole('button', { name: 'Conferma' }));
    await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith(7));
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('accesso finito (signed-out): fa uscire e mostra che l\'accesso è scaduto', async () => {
    tokenResult({ status: 'signed-out' });
    await fillAndSend();
    expect(await screen.findByText('L\'accesso è scaduto: accedi di nuovo con Discord e invia il ticket.')).toBeInTheDocument();
    expect(endExpiredSiteSession).toHaveBeenCalledTimes(1);
    expect(submitDisconnectionTicket).not.toHaveBeenCalled();
  });

  it('token pronto: invia il ticket con quel token', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(submitDisconnectionTicket).mockResolvedValue({ isSuccess: true, value: 7 });
    await fillAndSend();
    await vi.waitFor(() => expect(submitDisconnectionTicket).toHaveBeenCalledWith('site-token', expect.anything()));
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });
});
