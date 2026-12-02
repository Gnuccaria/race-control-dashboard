import { lazy, Suspense } from 'react';
import { RouterProvider } from 'react-router/dom';
import { AuthGate } from '@/features/auth/AuthGate';
import { UpdateGate } from '@/features/updates/UpdateGate';
import { LocaleDocumentSync } from './LocaleDocumentSync/LocaleDocumentSync';
import { appRouter } from './router';

/**
 * Etichetta «SERVER LOCALE» / «PRODUZIONE · dati reali», solo in sviluppo. Nella build dell'installer
 * import.meta.env.DEV vale false: il ramo sparisce e il modulo dell'etichetta non viene nemmeno incluso.
 */
const ServerModeBadge = import.meta.env.DEV ? lazy(() => import('./ServerModeBadge/ServerModeBadge')) : null;

/** Radice dell'applicazione: all'avvio l'eventuale aggiornamento, poi il login con Discord e la navigazione tra gli strumenti. */
export function App() {
  return (
    <>
      <LocaleDocumentSync />
      {ServerModeBadge && (
        <Suspense fallback={null}>
          <ServerModeBadge />
        </Suspense>
      )}
      <UpdateGate>
        <AuthGate>
          <RouterProvider router={appRouter} />
        </AuthGate>
      </UpdateGate>
    </>
  );
}
