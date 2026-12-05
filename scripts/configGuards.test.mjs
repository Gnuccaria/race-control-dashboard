// Controlli sulle configurazioni: vite.config.ts (installer e server locale), permessi HTTP di Tauri e installazioni npm nei workflow.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
    const configFactory = await loadViteConfig({ VITE_CREW_API_URL: 'https://race-control-api.esempio.workers.dev', VITE_APP_SERVER: '' });
    const config = configFactory({ command: 'build', mode: 'production' });
    expect(config.define['import.meta.env.VITE_CREW_API_URL']).toBe('"https://race-control-api.esempio.workers.dev"');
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

describe('installazioni npm nei workflow', () => {
  const workflowFiles = readdirSync(join(dirname(fileURLToPath(import.meta.url)), '../.github/workflows'))
    .filter((name) => /\.ya?ml$/.test(name));
  const workflowLines = workflowFiles.flatMap((name) =>
    readText(`../.github/workflows/${name}`)
      .split('\n')
      .map((line, index) => ({ where: `${name}:${index + 1}`, line })),
  );

  it('ogni npm ci ha --ignore-scripts', () => {
    const npmCiLines = workflowLines.filter(({ line }) => /\bnpm ci\b/.test(line));
    // Senza righe trovate il test passerebbe a vuoto: almeno quelle di ci.yml devono esserci.
    expect(npmCiLines.length).toBeGreaterThan(0);
    const withoutFlag = npmCiLines.filter(({ line }) => !line.includes('--ignore-scripts')).map(({ where }) => where);
    expect(withoutFlag).toEqual([]);
  });

  it('nessun npm install, da cui gli script di installazione rientrerebbero', () => {
    const npmInstallLines = workflowLines.filter(({ line }) => /\bnpm install\b/.test(line)).map(({ where }) => where);
    expect(npmInstallLines).toEqual([]);
  });
});
