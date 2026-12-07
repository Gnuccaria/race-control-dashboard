// Controlli sulle configurazioni: vite.config.ts (installer e server locale), permessi HTTP di Tauri e installazioni npm
// nei workflow, nelle istruzioni di CLAUDE.md e nell'hook SessionStart.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NPM_CI_ARGS } from '../.claude/hooks/install-dependencies.mjs';
import { THEME_PREFERENCE_STORAGE_KEY } from '../src/features/theme/themePreferenceStore.ts';

// Percorsi relativi a questa cartella (in jsdom new URL(…, import.meta.url) non dà un URL file:).
const readText = (path) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), path), 'utf8');
const readJson = (path) => JSON.parse(readText(path));

async function loadViteConfig(env) {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return (await import('../vite.config.ts')).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('vite.config.ts', () => {
  it('ferma la build dell\'installer se VITE_CREW_API_URL punta a 127.0.0.1 o localhost', async () => {
    for (const localUrl of ['http://127.0.0.1:8787', 'http://localhost:8787']) {
      const configFactory = await loadViteConfig({ VITE_CREW_API_URL: localUrl, VITE_APP_SERVER: '' });
      expect(() => configFactory({ command: 'build', mode: 'production' })).toThrow(/Build dell'installer fermata/);
    }
  });

  it('lascia compilare l\'installer verso il server su Cloudflare', async () => {
    const configFactory = await loadViteConfig({ VITE_CREW_API_URL: 'https://race-control-api.race-control-dashboard.workers.dev', VITE_APP_SERVER: '' });
    const config = configFactory({ command: 'build', mode: 'production' });
    expect(config.define['import.meta.env.VITE_CREW_API_URL']).toBe('"https://race-control-api.race-control-dashboard.workers.dev"');
  });

  it('in sviluppo con il server locale usa 127.0.0.1:8787, non l\'indirizzo di produzione', async () => {
    const configFactory = await loadViteConfig({
      VITE_CREW_API_URL: 'http://127.0.0.1:8787',
      VITE_APP_SERVER: 'local',
      VITE_DISCORD_GUILD_ID: '1',
      VITE_DISCORD_ORGANIZATION_ROLE_ID: '2',
      VITE_DISCORD_RACE_CONTROL_ROLE_ID: '3',
      VITE_DISCORD_STEWARDS_ROLE_ID: '4',
    });
    const config = configFactory({ command: 'serve', mode: 'development' });
    expect(config.define['import.meta.env.VITE_CREW_API_URL']).toBe('"http://127.0.0.1:8787"');
  });

  it('con il server locale e senza ID Discord di prova si ferma prima di partire', async () => {
    const configFactory = await loadViteConfig({ VITE_CREW_API_URL: 'http://127.0.0.1:8787', VITE_APP_SERVER: 'local' });
    expect(() => configFactory({ command: 'serve', mode: 'development' })).toThrow(/mancano gli ID del server Discord di prova/);
  });
});

// Indirizzo del server consentito dalla capability HTTP dell'installer.
const ALLOWED_SERVER_URL = 'https://race-control-api.race-control-dashboard.workers.dev';

describe('vite.config.ts e capability HTTP', () => {
  it('ferma la build se VITE_CREW_API_URL non ha l\'origine consentita dalla capability', async () => {
    const wrongUrls = [
      'https://altro-server.race-control-dashboard.workers.dev',
      'https://race-control-api.altro.workers.dev',
      'http://race-control-api.race-control-dashboard.workers.dev',
      'https://race-control-api.race-control-dashboard.workers.dev:8443',
      'non è un indirizzo',
    ];
    for (const serverUrl of wrongUrls) {
      const configFactory = await loadViteConfig({ VITE_CREW_API_URL: serverUrl, VITE_APP_SERVER: '' });
      expect(() => configFactory({ command: 'build', mode: 'production' }), serverUrl).toThrow(/capability HTTP/);
    }
  });

  it('si ferma anche in sviluppo verso il server online (npm run dev, desktop:dev:online)', async () => {
    for (const appServer of ['', 'online']) {
      const configFactory = await loadViteConfig({ VITE_CREW_API_URL: 'https://race-control-api.altro.workers.dev', VITE_APP_SERVER: appServer });
      expect(() => configFactory({ command: 'serve', mode: 'development' })).toThrow(/capability HTTP/);
    }
  });

  it('lascia compilare con l\'origine giusta, anche con la / finale, un percorso o le maiuscole', async () => {
    for (const serverUrl of [`${ALLOWED_SERVER_URL}/`, `${ALLOWED_SERVER_URL}/api`, ALLOWED_SERVER_URL.toUpperCase(), ALLOWED_SERVER_URL.toUpperCase().replace('HTTPS', 'https')]) {
      const configFactory = await loadViteConfig({ VITE_CREW_API_URL: serverUrl, VITE_APP_SERVER: '' });
      expect(() => configFactory({ command: 'build', mode: 'production' }), serverUrl).not.toThrow();
    }
  });

  it('con il server locale non applica il controllo della capability', async () => {
    const configFactory = await loadViteConfig({
      VITE_CREW_API_URL: 'http://127.0.0.1:8787',
      VITE_APP_SERVER: 'local',
      VITE_DISCORD_GUILD_ID: '1',
      VITE_DISCORD_ORGANIZATION_ROLE_ID: '2',
      VITE_DISCORD_RACE_CONTROL_ROLE_ID: '3',
      VITE_DISCORD_STEWARDS_ROLE_ID: '4',
    });
    expect(() => configFactory({ command: 'serve', mode: 'development' })).not.toThrow();
  });

  it('capabilities/default.json consente esattamente l\'API di Discord e l\'indirizzo del server', () => {
    const capability = readJson('../src-tauri/capabilities/default.json');
    const httpPermissions = capability.permissions.filter((permission) => permission?.identifier === 'http:default');
    expect(httpPermissions).toHaveLength(1);
    expect(httpPermissions[0].allow).toEqual([{ url: 'https://discord.com/api/*' }, { url: `${ALLOWED_SERVER_URL}/*` }]);
    expect(capability.description).toContain('indirizzo esatto del server');
  });
});

describe('permessi HTTP di Tauri', () => {
  it('l\'installer (capabilities/default.json) non può chiamare server locali', () => {
    const text = readText('../src-tauri/capabilities/default.json');
    expect(text).not.toMatch(/127\.0\.0\.1|localhost|http:\/\/(?!ipc)/);
  });

  it('tauri.local.conf.json aggiunge solo http://127.0.0.1:8787 e mantiene i permessi di default', () => {
    const localConfig = readJson('../src-tauri/tauri.local.conf.json');
    expect(Object.keys(localConfig).filter((key) => key !== '$schema')).toEqual(['app']);
    const capabilities = localConfig.app.security.capabilities;
    expect(capabilities[0]).toBe('default');
    expect(capabilities).toHaveLength(2);
    expect(capabilities[1].windows).toEqual(['main']);
    expect(capabilities[1].permissions).toEqual([{ identifier: 'http:default', allow: [{ url: 'http://127.0.0.1:8787/*' }] }]);
  });

  it('solo desktop:dev:local usa tauri.local.conf.json; l\'installer no', () => {
    const packageJson = readJson('../package.json');
    const releaseWorkflow = readText('../.github/workflows/desktop-release.yml');
    const startLocalApp = readText('./startLocalApp.mjs');
    expect(startLocalApp).toContain('src-tauri/tauri.local.conf.json');
    expect(JSON.stringify(packageJson.scripts)).not.toContain('tauri.local.conf.json');
    expect(releaseWorkflow).not.toContain('tauri.local.conf.json');
  });
});

describe('site/index.html', () => {
  const siteHtml = readText('../site/index.html');
  const scriptTags = [...siteHtml.matchAll(/<script\b([^>]*)>/gi)];

  it('non contiene script in linea, così la CSP non deve consentirli', () => {
    expect(scriptTags.length).toBeGreaterThan(0);
    for (const [, attributes] of scriptTags) expect(attributes).toMatch(/\bsrc\s*=/i);
  });

  it('carica theme-init.js nell\'<head>, sincrono e prima del codice del sito', () => {
    const themeScript = siteHtml.indexOf('<script src="/theme-init.js"></script>');
    expect(themeScript).toBeGreaterThan(-1);
    expect(themeScript).toBeLessThan(siteHtml.indexOf('</head>'));
    expect(themeScript).toBeLessThan(siteHtml.indexOf('/src/main.tsx'));
  });

  it('theme-init.js applica la modalità notte salvata con la stessa chiave dell\'app', () => {
    const themeInit = readText('../site/public/theme-init.js');
    expect(themeInit).toContain(`'${THEME_PREFERENCE_STORAGE_KEY}'`);
    expect(themeInit).toContain('document.documentElement.dataset.theme');
  });
});

// npm ci e i suoi alias (cit, install-ci-test), con uno o più spazi.
const npmCiCommand = /\bnpm\s+(ci|cit|install-ci-test)\b/;
// Il flag vale solo da solo: --ignore-scripts=false riattiverebbe gli script.
const ignoreScriptsFlag = /--ignore-scripts(?![=\w-])/;
// npm install e gli altri comandi che lanciano gli script di installazione.
const npmInstallCommand = /\bnpm\s+(i|install|add|it|install-test|rebuild)\b/;

describe('installazioni npm nei workflow', () => {
  const workflowFiles = readdirSync(join(dirname(fileURLToPath(import.meta.url)), '../.github/workflows'))
    .filter((name) => /\.ya?ml$/.test(name));
  const workflowLines = workflowFiles.flatMap((name) =>
    readText(`../.github/workflows/${name}`)
      .split('\n')
      .map((line, index) => ({ where: `${name}:${index + 1}`, line })),
  );

  it('ogni npm ci ha --ignore-scripts', () => {
    const npmCiLines = workflowLines.filter(({ line }) => npmCiCommand.test(line));
    // Senza righe trovate il test passerebbe a vuoto: almeno quelle di ci.yml devono esserci.
    expect(npmCiLines.length).toBeGreaterThan(0);
    const withoutFlag = npmCiLines.filter(({ line }) => !ignoreScriptsFlag.test(line)).map(({ where }) => where);
    expect(withoutFlag).toEqual([]);
  });

  it('nessun npm install, da cui gli script di installazione rientrerebbero', () => {
    const npmInstallLines = workflowLines.filter(({ line }) => npmInstallCommand.test(line)).map(({ where }) => where);
    expect(npmInstallLines).toEqual([]);
  });

  it('le espressioni riconoscono le varianti che aggirerebbero il controllo', () => {
    for (const line of ['npm ci', 'npm  ci --prefix server', 'npm cit', 'npm install-ci-test']) expect(npmCiCommand.test(line)).toBe(true);
    expect(ignoreScriptsFlag.test('npm ci --ignore-scripts --no-audit')).toBe(true);
    expect(ignoreScriptsFlag.test('npm ci --ignore-scripts')).toBe(true);
    expect(ignoreScriptsFlag.test('npm ci --ignore-scripts=false')).toBe(false);
    for (const line of ['npm install', 'npm  install x', 'npm i x', 'npm add x', 'npm it', 'npm install-test', 'npm rebuild']) {
      expect(npmInstallCommand.test(line)).toBe(true);
    }
    for (const line of ['npm init', 'npm run check', 'npm ci --ignore-scripts']) expect(npmInstallCommand.test(line)).toBe(false);
  });
});

describe('installazioni npm nelle istruzioni per l\'agente', () => {
  // I comandi fra apici inversi di CLAUDE.md; quelli preceduti da «mai» sono divieti, non istruzioni.
  // Per questo nella riga «Installare» i divieti vanno scritti nella forma «mai `…`».
  const commands = [...readText('../CLAUDE.md').matchAll(/(\bmai\s+)?`([^`\n]+)`/gi)]
    .filter(([, prohibition]) => !prohibition)
    .map(([, , command]) => command);

  it('CLAUDE.md installa con npm ci --ignore-scripts, nella radice e in server/', () => {
    const npmCiCommands = commands.filter((command) => npmCiCommand.test(command));
    expect(npmCiCommands.filter((command) => !command.includes('--prefix')).length).toBeGreaterThan(0);
    expect(npmCiCommands.filter((command) => command.includes('--prefix server')).length).toBeGreaterThan(0);
    expect(npmCiCommands.filter((command) => !ignoreScriptsFlag.test(command))).toEqual([]);
  });

  it('CLAUDE.md non indica npm install', () => {
    expect(commands.filter((command) => npmInstallCommand.test(command))).toEqual([]);
  });

  it('l\'hook SessionStart installa con npm ci --ignore-scripts', () => {
    expect(npmCiCommand.test(`npm ${NPM_CI_ARGS.join(' ')}`)).toBe(true);
    expect(ignoreScriptsFlag.test(NPM_CI_ARGS.join(' '))).toBe(true);
  });
});
