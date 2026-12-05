import '@fontsource-variable/saira/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { CREW_API_URL } from './config/apiConfig';
import { restoreSavedSession } from './features/auth/authSessionStore';
import { applyThemePreference, getThemePreference } from './features/theme/themePreferenceStore';
import './styles/global.css';

// In sviluppo: a quale server è collegata l'app (desktop:dev:local o desktop:dev:online). Mai nell'installer.
if (import.meta.env.DEV) {
  const serverMode = import.meta.env.VITE_APP_SERVER === 'local' ? 'SERVER LOCALE' : import.meta.env.VITE_APP_SERVER === 'online' ? 'PRODUZIONE (dati reali)' : 'server';
  console.info(`[Race Control] ${serverMode}: ${CREW_API_URL || '(nessun indirizzo)'}`);
}

// Lo script in index.html ha già colorato la pagina; qui si allinea anche la finestra desktop.
applyThemePreference(getThemePreference());
// Se l'utente aveva scelto "Ricorda l'accesso", rinnova la sessione e ricontrolla il ruolo.
void restoreSavedSession();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Elemento #root non trovato in index.html');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
const unusedForCiCheck = 1;
