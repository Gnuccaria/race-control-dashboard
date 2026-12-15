import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setLanguagePreference } from '@/i18n/languagePreferenceStore';
import { TEST_CHAMPIONSHIPS } from '@shared/testChampionships';
import { TEST_CARS } from './testCars';
import { TEST_TRACKS } from './testTracks';

// Le pagine si caricano in lazy: con tutti i test in parallelo il primo caricamento può superare il secondo predefinito.
configure({ asyncUtilTimeout: 10_000 });

// jsdom non implementa matchMedia: simuliamo un dispositivo in tema chiaro.
vi.stubGlobal('matchMedia', (mediaQuery: string) => ({
  matches: false,
  media: mediaQuery,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}));

// jsdom non implementa scrollIntoView (usato dagli elenchi a discesa per mostrare l'opzione scelta).
Element.prototype.scrollIntoView ??= () => undefined;

// jsdom non implementa showModal/close di <dialog>: basta gestire l'attributo open.
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};

// jsdom 27 nasconde i [popover] chiusi ma non implementa showPopover né popovertarget: nei test
// la tendina in alto a destra resta sempre visibile, così se ne possono usare i comandi.
const popoverStyle = document.createElement('style');
popoverStyle.textContent = '[popover] { display: block; }';
document.head.append(popoverStyle);
HTMLElement.prototype.showPopover ??= () => undefined;
HTMLElement.prototype.hidePopover ??= () => undefined;

// Le auto arrivano dal server: nei test l'elenco è sempre quello della migrazione.
vi.mock('@/features/cars/carApi', () => ({
  fetchCars: vi.fn(() => Promise.resolve({ isSuccess: true, value: TEST_CARS })),
  refreshCars: vi.fn(),
}));

// Anche i campionati: i due della migrazione 0028; creazione, modifica ed eliminazione si simulano nei singoli test.
vi.mock('@/features/championships/services/championshipApi', () => ({
  fetchChampionships: vi.fn(() => Promise.resolve({ isSuccess: true, value: TEST_CHAMPIONSHIPS })),
  fetchChampionship: vi.fn(),
  createChampionship: vi.fn(),
  updateChampionship: vi.fn(),
  deleteChampionships: vi.fn(),
}));

// Anche le piste: un piccolo elenco con nazioni, configurazioni e senso inverso.
vi.mock('@/features/tracks/trackApi', () => ({
  fetchTracks: vi.fn(() => Promise.resolve({ isSuccess: true, value: TEST_TRACKS })),
  refreshTracks: vi.fn(),
}));

// Ruoli del server Discord per il menu del ruolo dell'equipaggio: nessuno collegato; i casi particolari nei singoli test.
vi.mock('@/features/crews/services/discordRoleApi', () => ({
  fetchDiscordRoles: vi.fn(() =>
    Promise.resolve({
      isSuccess: true,
      value: [
        { id: '1571641908688588963', name: '#16 Vez Team Lime', linkedCrew: null },
        { id: '1571641908688588944', name: '#44 Firestarter Project', linkedCrew: null },
      ],
    }),
  ),
}));

// I test verificano i testi italiani, indipendentemente dalla lingua di jsdom.
beforeEach(() => {
  setLanguagePreference('it');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});
