import { CREW_API_URL } from '@/config/apiConfig';
import type { Locale } from '@/i18n/locales';
import { useLocale } from '@/i18n/useI18n';
import styles from './ServerModeBadge.module.css';

/**
 * Testi dell'etichetta di sviluppo, nelle 4 lingue. Stanno qui e non in src/i18n/messages di proposito:
 * questo modulo si carica solo in sviluppo (vedi App.tsx), così nell'installer non c'è nemmeno il testo.
 */
const LABELS: Record<Locale, { local: string; online: string }> = {
  it: { local: 'SERVER LOCALE', online: 'PRODUZIONE · dati reali' },
  en: { local: 'LOCAL SERVER', online: 'PRODUCTION · live data' },
  fr: { local: 'SERVEUR LOCAL', online: 'PRODUCTION · données réelles' },
  de: { local: 'LOKALER SERVER', online: 'PRODUKTION · echte Daten' },
};

export type ServerMode = 'local' | 'online';

/** In sviluppo mostra a quale server è collegata l'app: locale (desktop:dev:local) o produzione (desktop:dev:online). */
export default function ServerModeBadge({ serverMode = import.meta.env.VITE_APP_SERVER }: { serverMode?: ServerMode | undefined }) {
  const locale = useLocale();
  if (serverMode !== 'local' && serverMode !== 'online') return null;
  const label = serverMode === 'local' ? `${LABELS[locale].local} · ${CREW_API_URL}` : LABELS[locale].online;
  return (
    <div className={`${styles.badge} ${styles[serverMode]}`} role="status" data-server-mode={serverMode}>
      {label}
    </div>
  );
}
