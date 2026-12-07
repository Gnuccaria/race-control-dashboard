// Applica la modalità notte scelta prima del primo disegno (stessa chiave dell'app, vedi themePreferenceStore.ts).
// Caricato da site/index.html senza defer né type="module", così gira prima che la pagina si disegni.
try {
  const storedThemePreference = localStorage.getItem('app:theme-preference');
  if (storedThemePreference === 'light' || storedThemePreference === 'dark') {
    document.documentElement.dataset.theme = storedThemePreference;
  }
} catch {}
