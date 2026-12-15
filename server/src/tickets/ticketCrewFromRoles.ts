import type { TicketCrewOption, TicketCrewProblem } from '../../../shared/disconnectionTicketRules';
import type { SqlDatabase } from '../database/sqlDatabase';
import { findTicketCrewsByRoleIds } from './ticketRepository';

/** roleId: il ruolo Discord dell'equipaggio, che il bot menziona quando scrive il risultato. */
export type TicketCrewLookup = { readonly crew: TicketCrewOption; readonly roleId: string } | { readonly problem: TicketCrewProblem };

/**
 * Equipaggio di chi apre un ticket o una protesta: solo dall'ID del ruolo Discord collegato nella scheda
 * dell'equipaggio (discord_role_id), tra gli ID dei ruoli dell'utente (arrivano dal suo accesso). Il nome del
 * ruolo non conta e non serve il bot.
 * - nessun equipaggio collegato a quei ruoli: no-crew-role;
 * - più equipaggi in campionato: multiple-crew-roles (non se ne sceglie uno);
 * - collegati solo equipaggi senza campionati: crew-not-found.
 */
export async function findTicketCrewFromRoles(database: SqlDatabase, roleIds: readonly string[]): Promise<TicketCrewLookup> {
  const linkedCrews = await findTicketCrewsByRoleIds(database, roleIds);
  if (linkedCrews.length === 0) return { problem: 'no-crew-role' };
  const crewsInChampionship = linkedCrews.flatMap(({ crew, roleId }) => (crew ? [{ crew, roleId }] : []));
  if (crewsInChampionship.length > 1) return { problem: 'multiple-crew-roles' };
  const [linkedCrew] = crewsInChampionship;
  return linkedCrew ?? { problem: 'crew-not-found' };
}
