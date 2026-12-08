import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ProtestFormData, submitProtest } from '../../api/protests';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../../auth/siteAuthStore';
import { ProtestForm } from './ProtestForm';

/** Store dell'accesso simulato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella il componente farebbe uscire. */
vi.mock('../../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
}));

vi.mock('../../api/protests', () => ({ submitProtest: vi.fn(), uploadProtestVideo: vi.fn() }));

const FORM_DATA: ProtestFormData = {
  crew: { id: 1, number: 16, name: 'Vez Team Lime', championships: ['Cool1 FIE Championship'] },
  races: [{ id: 5, name: 'Gara di Monza', round: 3, championship: 'Cool1 FIE Championship', raceDate: '2026-12-01', session: 'race' }],
  otherCrews: [],
};

async function fillAndSend() {
  const user = userEvent.setup();
  render(<ProtestForm formState={{ status: 'ready', data: FORM_DATA }} onSent={vi.fn()} />);
  await user.selectOptions(screen.getByRole('combobox', { name: 'Gara' }), '5');
  await user.type(await screen.findByLabelText('Stint'), '2');
  await user.type(screen.getByLabelText('Giro dello stint'), '14');
  await user.type(screen.getByLabelText('Curva'), 'Variante Ascari');
  await user.click(screen.getByRole('button', { name: 'Invia protesta' }));
  await user.click(await screen.findByRole('button', { name: 'Conferma' }));
}

const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('modulo della protesta: token per l\'invio', () => {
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
    expect(submitProtest).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Curva')).toHaveValue('Variante Ascari');
    expect(screen.getByLabelText('Giro dello stint')).toHaveValue('14');
    expect(screen.getByRole('button', { name: 'Invia protesta' })).toBeEnabled();
  });

  it('accesso finito (signed-out): fa uscire e mostra che l\'accesso è scaduto', async () => {
    tokenResult({ status: 'signed-out' });
    await fillAndSend();
    expect(await screen.findByText('L\'accesso è scaduto: accedi di nuovo con Discord e invia la protesta.')).toBeInTheDocument();
    expect(endExpiredSiteSession).toHaveBeenCalledTimes(1);
    expect(submitProtest).not.toHaveBeenCalled();
  });

  it('token pronto: invia la protesta con quel token', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(submitProtest).mockResolvedValue({ isSuccess: true, value: 9 });
    await fillAndSend();
    await vi.waitFor(() => expect(submitProtest).toHaveBeenCalledWith('site-token', expect.objectContaining({ raceId: 5, stint: 2, lap: 14 })));
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });
});
