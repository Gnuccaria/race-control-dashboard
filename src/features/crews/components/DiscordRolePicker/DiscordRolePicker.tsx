import type { DiscordRoleOption } from '@shared/crewRules';
import { FormField } from '@/components/form/FormField/FormField';
import { Select } from '@/components/ui/Select/Select';
import { useServerQuery } from '@/hooks/useServerQuery';
import { useI18n } from '@/i18n/useI18n';
import { fetchDiscordRoles } from '../../services/discordRoleApi';

interface DiscordRolePickerProps {
  /** Equipaggio in modifica (assente in creazione): il suo ruolo non va segnato come «già collegato». */
  readonly crewId?: number;
  readonly selectedRoleId: string;
  readonly onRoleChange: (roleId: string) => void;
}

/**
 * Menu dei ruoli del server Discord (nome e ID tra parentesi: un menu nativo non ha stili diversi dentro l'opzione), per non dover copiare l'ID a mano: la scelta riempie la casella
 * «Ruolo Discord», che resta modificabile. Se i ruoli non si leggono, lo dice e resta solo la casella.
 * Un ruolo già collegato a un altro equipaggio si può scegliere, ma il server rifiuterà il salvataggio.
 */
export function DiscordRolePicker({ crewId, selectedRoleId, onRoleChange }: DiscordRolePickerProps) {
  const { messages } = useI18n();
  const crewTexts = messages.crews;
  const { queryState } = useServerQuery('crew-discord-roles', fetchDiscordRoles);

  // Bot che non risponde: «incolla l'ID a mano»; per gli altri errori (es. accesso scaduto) il loro testo.
  if (queryState.status === 'failed') return <p role="status">{messages.serverErrors[queryState.errorKind]}</p>;

  const roles: readonly DiscordRoleOption[] = queryState.status === 'loaded' ? queryState.value : [];
  const options = roles.map((role) => {
    const roleLabel = `${role.name} (${role.id})`;
    const otherCrew = role.linkedCrew && role.linkedCrew.id !== crewId ? role.linkedCrew : null;
    return {
      value: role.id,
      label: otherCrew ? `${roleLabel} · ${crewTexts.discordRoleLinkedTo(`#${otherCrew.number} ${otherCrew.name}`)}` : roleLabel,
    };
  });

  return (
    <FormField label={crewTexts.discordRolePicker}>
      {(controlProps) => (
        <Select
          id={controlProps.id}
          aria-describedby={controlProps['aria-describedby']}
          disabled={queryState.status === 'loading'}
          value={options.some((option) => option.value === selectedRoleId) ? selectedRoleId : ''}
          options={options}
          placeholderLabel={queryState.status === 'loading' ? crewTexts.discordRolesLoading : crewTexts.discordRolePickerPlaceholder}
          onValueChange={onRoleChange}
        />
      )}
    </FormField>
  );
}
