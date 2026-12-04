import { screen, waitFor, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/**
 * Menu (select) che contiene già l'opzione indicata. Molti menu compaiono subito, vuoti o con «Caricamento…», e
 * ricevono le opzioni solo quando la lettura dal server (useServerQuery) ha risposto e React ha ridisegnato; un
 * modulo con una `key` che cambia (per esempio entrando in «Modifica» o dopo il salvataggio) ricrea il menu e
 * ricomincia il caricamento. Si aspetta l'opzione, non solo il menu: con il computer sotto carico la differenza
 * si vede («Value … not found in options», «Caricamento delle auto…»). waitFor ricerca ogni volta anche il menu,
 * perché nel frattempo può essere sostituito.
 */
export function findMenuWithOption(menuName: string, optionName: string): Promise<HTMLElement> {
  return waitFor(() => {
    const menu = screen.getByRole('combobox', { name: menuName });
    within(menu).getByRole('option', { name: optionName });
    return menu;
  });
}

/** Sceglie l'opzione nel menu quando l'opzione è arrivata. */
export async function chooseLoadedOption(user: ReturnType<typeof userEvent.setup>, menuName: string, optionName: string): Promise<void> {
  await user.selectOptions(await findMenuWithOption(menuName, optionName), optionName);
}
