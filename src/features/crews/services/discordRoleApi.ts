import type { DiscordRoleOption } from '@shared/crewRules';
import { requestServerApi } from '@/services/serverApi';

/** Ruoli del server Discord della lega (solo Organizzazione), per scegliere quello dell'equipaggio. */
export const fetchDiscordRoles = () =>
  requestServerApi({ method: 'GET', path: '/crews/discord-roles' }, (responseBody) => (responseBody as { roles: DiscordRoleOption[] }).roles);
