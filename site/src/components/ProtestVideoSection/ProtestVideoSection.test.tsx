import '@testing-library/jest-dom/vitest';
import type { SiteProtest } from '@shared/protestRules';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addProtestYoutube, uploadProtestVideo } from '../../api/protests';
import { endExpiredSiteSession, getSiteAccessToken, type SiteAccessTokenResult } from '../../auth/siteAuthStore';
import { ProtestVideoSection } from './ProtestVideoSection';

/** Store dell'accesso simulato. getFreshSiteAccessToken dà null, come la funzione vera con il token non pronto: con quella il componente farebbe uscire. */
vi.mock('../../auth/siteAuthStore', () => ({
  getSiteAccessToken: vi.fn(),
  getFreshSiteAccessToken: vi.fn(() => Promise.resolve(null)),
  endExpiredSiteSession: vi.fn(),
}));

vi.mock('../../api/protests', () => ({ addProtestYoutube: vi.fn(), fetchProtestVideoBlob: vi.fn(), uploadProtestVideo: vi.fn() }));

const PROTEST: SiteProtest = {
  id: 9,
  crew: { id: 1, number: 16, name: 'Vez Team Lime' },
  championship: 'Cool1 FIE Championship',
  race: { id: 5, name: 'Gara di Monza', round: 3, championship: 'Cool1 FIE Championship' },
  session: 'race',
  stint: 2,
  lap: 14,
  corner: 'Variante Ascari',
  description: '',
  youtubeVideoId: null,
  otherCrews: [],
  video: null,
  status: 'open',
  reviewedAt: null,
  submittedByName: 'Pilota',
  submittedByUsername: 'pilota',
  createdAt: new Date().toISOString(),
  canAddVideo: false,
  canAddYoutube: true,
};

async function addLink() {
  const user = userEvent.setup();
  render(<ProtestVideoSection protest={PROTEST} initialVideoProblem={null} onChanged={vi.fn()} />);
  await user.type(screen.getByLabelText('Link YouTube'), 'https://youtu.be/dQw4w9WgXcQ');
  await user.click(screen.getByRole('button', { name: 'Aggiungi il link' }));
}

const tokenResult = (result: SiteAccessTokenResult) => vi.mocked(getSiteAccessToken).mockResolvedValue(result);

describe('video della protesta: token per il link YouTube', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['unavailable', 'Invio non riuscito: riprova tra poco.'],
    ['too-many-requests', 'Troppe richieste in poco tempo da questa rete: attendi un minuto e riprova.'],
  ] as const)('rinnovo non riuscito per un momento (%s): errore del link, non fa uscire e il link resta', async (problem, message) => {
    tokenResult({ status: 'unavailable', problem });
    await addLink();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
    expect(addProtestYoutube).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Link YouTube')).toHaveValue('https://youtu.be/dQw4w9WgXcQ');
    expect(screen.getByRole('button', { name: 'Aggiungi il link' })).toBeEnabled();
  });

  it('token pronto: aggiunge il link con quel token', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(addProtestYoutube).mockResolvedValue({ isSuccess: true, value: PROTEST });
    await addLink();
    await vi.waitFor(() => expect(addProtestYoutube).toHaveBeenCalledWith('site-token', 9, 'https://youtu.be/dQw4w9WgXcQ'));
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
  });

  it('accesso finito (signed-out): fa uscire', async () => {
    tokenResult({ status: 'signed-out' });
    await addLink();
    expect(await screen.findByText('L\'accesso è scaduto: accedi di nuovo con Discord e invia la protesta.')).toBeInTheDocument();
    expect(endExpiredSiteSession).toHaveBeenCalledTimes(1);
  });
});

async function uploadVideo() {
  const user = userEvent.setup();
  render(<ProtestVideoSection protest={{ ...PROTEST, canAddVideo: true, canAddYoutube: false }} initialVideoProblem={null} onChanged={vi.fn()} />);
  await user.upload(screen.getByLabelText('Video', { selector: 'input[type="file"]' }), new File(['video'], 'giro.mp4', { type: 'video/mp4' }));
  await user.click(await screen.findByRole('button', { name: 'Carica il video' }));
}

describe('video della protesta: token per il caricamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rinnovo non riuscito per un momento: problema «non riuscito» del video, non fa uscire e il video resta scelto', async () => {
    tokenResult({ status: 'unavailable', problem: 'too-many-requests' });
    await uploadVideo();
    expect(await screen.findByText('Il video non è stato caricato: il caricamento non è riuscito.')).toBeInTheDocument();
    expect(endExpiredSiteSession).not.toHaveBeenCalled();
    expect(uploadProtestVideo).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Carica il video' })).toBeEnabled();
  });

  it('accesso finito (signed-out): fa uscire, senza caricare', async () => {
    tokenResult({ status: 'signed-out' });
    await uploadVideo();
    await vi.waitFor(() => expect(endExpiredSiteSession).toHaveBeenCalledTimes(1));
    expect(uploadProtestVideo).not.toHaveBeenCalled();
  });

  it('token pronto: carica il video con quel token', async () => {
    tokenResult({ status: 'ready', accessToken: 'site-token' });
    vi.mocked(uploadProtestVideo).mockResolvedValue({ isSuccess: true });
    await uploadVideo();
    await vi.waitFor(() => expect(uploadProtestVideo).toHaveBeenCalledWith('site-token', 9, expect.any(File), expect.any(Function)));
  });
});
