// Test dell'hook delle migrazioni: i casi approvati da Niko (modifiche bloccate, letture e migrazioni nuove
// consentite), i comandi non analizzabili, l'elenco delle migrazioni esistenti preso da origin/main e la velocità.
// Si lanciano con `npm run test:all` / `npm run check`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { checkShellCommand, checkToolUse, existingMigrationNames } from './protect-migrations-rules.mjs';

const HOOK_PATH = join(dirname(fileURLToPath(import.meta.url)), 'protect-migrations.mjs');
const P = '/p';
const CONTEXT = { cwd: P, projectDir: P, protectedNames: new Set(['0001_create_crews.sql', '0003_add_crew_color.sql', '0035_protest_sessions.sql']) };
const M = `${P}/server/migrations`;
const H = 'EOF';
const bash = (command) => ({ command });
const inDir = (cwd) => ({ ...CONTEXT, cwd });

// [descrizione, strumento, input, esito atteso, contesto (facoltativo)]
const CASES = [
  // --- Strumenti di modifica ---
  ['Edit su 0001 (esistente)', 'Edit', { file_path: `${M}/0001_create_crews.sql`, old_string: 'a', new_string: 'b' }, 'blocca'],
  ['Write su 0035 (esistente)', 'Write', { file_path: `${M}/0035_protest_sessions.sql`, content: 'x' }, 'blocca'],
  ['MultiEdit su 0003 (esistente)', 'MultiEdit', { file_path: `${M}/0003_add_crew_color.sql`, edits: [] }, 'blocca'],
  ['Edit con percorso relativo a server/', 'Edit', { file_path: 'migrations/0001_create_crews.sql' }, 'blocca', inDir(`${P}/server`)],
  ['Edit con percorso non normalizzato', 'Edit', { file_path: `${P}/server/./migrations/../migrations/0001_create_crews.sql` }, 'blocca'],
  ['Write di una migrazione nuova (0036)', 'Write', { file_path: `${M}/0036_nuova.sql`, content: 'CREATE TABLE x (id INTEGER);' }, 'consente'],
  ['Edit di una migrazione nata nel branch (0036)', 'Edit', { file_path: `${M}/0036_nuova.sql`, old_string: 'a', new_string: 'b' }, 'consente'],
  ['Read di una migrazione esistente', 'Read', { file_path: `${M}/0001_create_crews.sql` }, 'consente'],
  ['Edit di un file con lo stesso nome fuori dalla cartella', 'Edit', { file_path: `${P}/docs/0001_create_crews.sql` }, 'consente'],
  ['Edit di un test sulle migrazioni', 'Edit', { file_path: `${P}/server/test/migrations.test.ts` }, 'consente'],
  // --- Terminale: modifiche bloccate ---
  ['sed -i su tutte le migrazioni', 'Bash', bash("sed -i 's/a/b/' server/migrations/*.sql"), 'blocca'],
  ['sed -i.bak su una migrazione', 'Bash', bash("sed -i.bak 's/a/b/' server/migrations/0001_create_crews.sql"), 'blocca'],
  ['perl -pi -e su una migrazione', 'Bash', bash("perl -pi -e 's/a/b/' server/migrations/0003_add_crew_color.sql"), 'blocca'],
  ['rm di una migrazione', 'Bash', bash('rm server/migrations/0001_create_crews.sql'), 'blocca'],
  ['rm -r della cartella', 'Bash', bash('rm -r server/migrations'), 'blocca'],
  ['rm -rf di server', 'Bash', bash('rm -rf server'), 'blocca'],
  ['rm -rf con jolly su server', 'Bash', bash('rm -rf serv*'), 'blocca'],
  ['mv di una migrazione', 'Bash', bash('mv server/migrations/0001_create_crews.sql server/migrations/0001_x.sql'), 'blocca'],
  ['mv della cartella server', 'Bash', bash('mv server server-vecchio'), 'blocca'],
  ['cp sopra una migrazione', 'Bash', bash('cp /tmp/x.sql server/migrations/0001_create_crews.sql'), 'blocca'],
  ['echo >> su una migrazione', 'Bash', bash('echo "ALTER TABLE x;" >> server/migrations/0003_add_crew_color.sql'), 'blocca'],
  ['> che svuota una migrazione', 'Bash', bash('> server/migrations/0001_create_crews.sql'), 'blocca'],
  ['cat > su una migrazione con heredoc', 'Bash', bash(`cat > server/migrations/0001_create_crews.sql <<'${H}'\nSELECT 1;\n${H}`), 'blocca'],
  ['tee su una migrazione', 'Bash', bash('echo x | tee server/migrations/0001_create_crews.sql'), 'blocca'],
  ['truncate di una migrazione', 'Bash', bash('truncate -s 0 server/migrations/0001_create_crews.sql'), 'blocca'],
  ['git rm di una migrazione', 'Bash', bash('git rm server/migrations/0001_create_crews.sql'), 'blocca'],
  ['git mv di una migrazione', 'Bash', bash('git mv server/migrations/0001_create_crews.sql server/migrations/x.sql'), 'blocca'],
  ['git checkout -- della cartella', 'Bash', bash('git checkout -- server/migrations'), 'blocca'],
  ['git restore di una migrazione', 'Bash', bash('git restore server/migrations/0001_create_crews.sql'), 'blocca'],
  ['cd server && rm migrations/0001', 'Bash', bash('cd server && rm migrations/0001_create_crews.sql'), 'blocca'],
  ['cd server/migrations && rm *.sql', 'Bash', bash('cd server/migrations && rm *.sql'), 'blocca'],
  ['rm 0001 scritto da solo', 'Bash', bash('rm 0001_create_crews.sql'), 'blocca'],
  ['nome spezzato tra virgolette', 'Bash', bash('rm "server/migrations/0001_cre""ate_crews.sql"'), 'blocca'],
  ['graffe', 'Bash', bash('rm server/migrations/{0001_create_crews,0002_x}.sql'), 'blocca'],
  ['jolly con ?', 'Bash', bash('rm server/migrations/000?_*.sql'), 'blocca'],
  ['find -delete', 'Bash', bash("find server -name '*.sql' -delete"), 'blocca'],
  ['find -exec sed -i', 'Bash', bash("find server/migrations -name '*.sql' -exec sed -i 's/a/b/' {} +"), 'blocca'],
  ['F=… ; rm $F', 'Bash', bash('F=server/migrations/0001_create_crews.sql; rm "$F"'), 'blocca'],
  ['$(…) dentro echo', 'Bash', bash('echo "$(rm server/migrations/0001_create_crews.sql)"'), 'blocca'],
  ["bash -c 'rm …'", 'Bash', bash("bash -c 'rm server/migrations/0001_create_crews.sql'"), 'blocca'],
  ['ls … | xargs rm', 'Bash', bash('ls server/migrations/*.sql | xargs rm'), 'blocca'],
  ['find … | xargs sed -i', 'Bash', bash("find server/migrations -name '*.sql' | xargs sed -i 's/a/b/'"), 'blocca'],
  ['python -c che scrive una migrazione', 'Bash', bash(`python3 -c "open('server/migrations/0001_create_crews.sql','w').write('')"`), 'blocca'],
  ['node -e che legge la cartella', 'Bash', bash(`node -e "require('fs').readdirSync('server/migrations')"`), 'blocca'],
  ['python heredoc che nomina una migrazione', 'Bash', bash(`python3 - <<'${H}'\np = '0003_add_crew_color.sql'\n${H}`), 'blocca'],
  // --- Terminale: letture, migrazioni nuove e testo consentiti ---
  ['cat di una migrazione', 'Bash', bash('cat server/migrations/0001_create_crews.sql'), 'consente'],
  ['head, tail, wc, ls', 'Bash', bash('head -5 server/migrations/0001_create_crews.sql; tail server/migrations/*.sql; wc -l server/migrations/*; ls server/migrations'), 'consente'],
  ['git diff, log, show, blame', 'Bash', bash('git diff main -- server/migrations && git log -- server/migrations && git show HEAD:server/migrations/0001_create_crews.sql && git blame server/migrations/0003_add_crew_color.sql'), 'consente'],
  ['git add e commit della cartella', 'Bash', bash('git add server/migrations && git commit -m "Migrazione 0036" -- server/migrations'), 'consente'],
  ['grep e rg nelle migrazioni', 'Bash', bash('grep -n crew server/migrations/*.sql && rg -n "ALTER" server/migrations'), 'consente'],
  ['ls … | xargs cat (lettura)', 'Bash', bash('ls server/migrations/*.sql | xargs cat'), 'consente'],
  ['xargs rm su altri file', 'Bash', bash("find dist -name '*.map' | xargs rm"), 'consente'],
  ['find senza azioni', 'Bash', bash("find server/migrations -name '*.sql'"), 'consente'],
  ['sed -n (lettura)', 'Bash', bash("sed -n '1,5p' server/migrations/0001_create_crews.sql"), 'consente'],
  ['diff tra due migrazioni', 'Bash', bash('diff server/migrations/0001_create_crews.sql server/migrations/0003_add_crew_color.sql'), 'consente'],
  ['cp da una migrazione verso /tmp', 'Bash', bash('cp server/migrations/0001_create_crews.sql /tmp/copia.sql'), 'consente'],
  ['cat > di una migrazione nuova', 'Bash', bash(`cat > server/migrations/0036_nuova.sql <<'${H}'\nALTER TABLE crews ADD COLUMN x TEXT;\n${H}`), 'consente'],
  ['sed -i su una migrazione nuova', 'Bash', bash("sed -i 's/a/b/' server/migrations/0036_nuova.sql"), 'consente'],
  ['rm di una migrazione nuova', 'Bash', bash('rm server/migrations/0036_nuova.sql'), 'consente'],
  ['wrangler: crea e applica in locale', 'Bash', bash('cd server && npx wrangler d1 migrations create DB x && npx wrangler d1 migrations apply DB --local'), 'consente'],
  ['npm run check, test e lint', 'Bash', bash('npm run check && cd server && npx vitest run test/migrations.test.ts'), 'consente'],
  ['commit che cita una migrazione nel messaggio', 'Bash', bash('git commit -m "Corregge l\'uso di 0001_create_crews.sql nel seed"'), 'consente'],
  ['echo che cita la cartella', 'Bash', bash('echo "Le migrazioni stanno in server/migrations"'), 'consente'],
  ['rm *.sql nella radice del progetto', 'Bash', bash('rm *.sql'), 'consente'],
  ['rm -rf di altre cartelle', 'Bash', bash('rm -rf dist site/dist node_modules/.cache'), 'consente'],
  ['mv di un altro file in server', 'Bash', bash('mv server/src/a.ts server/src/b.ts'), 'consente'],
];

describe('hook delle migrazioni: casi della tabella approvata', () => {
  it.each(CASES)('%s → %s', (_name, tool, input, expected, context = CONTEXT) => {
    expect(checkToolUse(tool, input, context) ? 'blocca' : 'consente').toBe(expected);
  });
});

describe('comando non analizzabile: si blocca', () => {
  it.each([
    ['virgolette non chiuse', 'rm "server/migrations/0001_create_crews.sql'],
    ['$( non chiuso', 'echo $(ls'],
    ['heredoc senza terminatore', "cat > x <<'EOF'\nriga"],
    ['comando molto lungo', `echo ${'a'.repeat(100_001)}`],
  ])('%s', (_name, command) => {
    expect(checkToolUse('Bash', { command }, CONTEXT)).toMatch(/comando non analizzabile/);
  });
});

describe('migrazioni esistenti: quelle su origin/main', () => {
  const root = mkdtempSync(join(tmpdir(), 'migrazioni-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
  const migrations = join(root, 'server/migrations');

  it('senza git valgono tutti i file .sql della cartella', () => {
    mkdirSync(migrations, { recursive: true });
    writeFileSync(join(migrations, '0001_a.sql'), 'x');
    writeFileSync(join(migrations, 'leggimi.md'), 'x');
    expect([...existingMigrationNames(root)]).toEqual(['0001_a.sql']);
  });

  it('con git valgono solo quelle già su origin/main: una migrazione nata nel branch resta modificabile', () => {
    git('init', '-q', '-b', 'trunk');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(migrations, '0002_b.sql'), 'x');
    const protectedNames = existingMigrationNames(root);
    expect([...protectedNames]).toEqual(['0001_a.sql']);
    const context = { cwd: root, projectDir: root, protectedNames };
    expect(checkToolUse('Edit', { file_path: join(migrations, '0001_a.sql') }, context)).toMatch(/già esistente/);
    expect(checkToolUse('Edit', { file_path: join(migrations, '0002_b.sql') }, context)).toBeNull();
  });
});

describe('hook come processo (come lo lancia Claude Code)', () => {
  const projectDir = join(dirname(HOOK_PATH), '..', '..');
  const runHook = (toolName, toolInput) =>
    spawnSync('node', [HOOK_PATH], {
      input: JSON.stringify({ tool_name: toolName, tool_input: toolInput, cwd: projectDir }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    });

  it('blocca con codice 2 la modifica di una migrazione del progetto e spiega cosa fare', () => {
    const result = runHook('Edit', { file_path: join(projectDir, 'server/migrations/0001_create_crews.sql'), old_string: 'a', new_string: 'b' });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Bloccato dalla protezione delle migrazioni/);
    expect(result.stderr).toMatch(/migrazione nuova/);
  });

  it('consente con codice 0 una migrazione nuova e gli strumenti che non modificano', () => {
    expect(runHook('Write', { file_path: join(projectDir, 'server/migrations/9999_prova.sql'), content: 'x' }).status).toBe(0);
    expect(runHook('Read', { file_path: join(projectDir, 'server/migrations/0001_create_crews.sql') }).status).toBe(0);
  });

  it('blocca anche un comando non analizzabile', () => {
    expect(runHook('Bash', { command: 'rm "server/migrations/0001_create_crews.sql' }).status).toBe(2);
  });

  it('con un input illeggibile esce con 0 (non indica né strumento né file), come l\'hook dei segreti', () => {
    expect(spawnSync('node', [HOOK_PATH], { input: 'non json', encoding: 'utf8' }).status).toBe(0);
  });
});

describe('velocità', () => {
  it('analizza un comando in molto meno di un millisecondo in media', () => {
    const commands = CASES.filter(([, tool]) => tool === 'Bash').map(([, , input]) => input.command);
    const rounds = 200;
    const start = performance.now();
    for (let round = 0; round < rounds; round++) for (const command of commands) checkShellCommand(command, CONTEXT);
    const averageMs = (performance.now() - start) / (rounds * commands.length);
    console.info(`Hook delle migrazioni: ${(averageMs * 1000).toFixed(1)} µs in media per comando`);
    expect(averageMs).toBeLessThan(1);
  });
});
