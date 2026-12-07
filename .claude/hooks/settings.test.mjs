// Test di .claude/settings.json: gli hook registrati esistono, i comandi senza conferma sono solo quelli sicuri
// e ciò che è irreversibile o tocca la produzione resta con conferma o vietato.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const projectDir = join(import.meta.dirname, '..', '..');
const settings = JSON.parse(readFileSync(join(projectDir, '.claude', 'settings.json'), 'utf8'));
const { allow, ask, deny } = settings.permissions;

describe('hook registrati', () => {
  const commands = Object.entries(settings.hooks).flatMap(([event, groups]) => groups.flatMap((group) => group.hooks.map((hook) => [event, group.matcher ?? '', hook.command])));

  it.each(commands)('%s %s → il file esiste', (_event, _matcher, command) => {
    const match = /\$CLAUDE_PROJECT_DIR\/(\S+?)"/.exec(command);
    expect(match).not.toBeNull();
    expect(existsSync(join(projectDir, match[1]))).toBe(true);
  });

  it('ci sono tutti gli hook del progetto, ognuno sugli strumenti giusti', () => {
    const registered = commands.map(([event, matcher, command]) => `${event} ${matcher} ${command.match(/hooks\/([\w-]+\.mjs)/)[1]}`);
    expect(registered).toEqual([
      'SessionStart  install-dependencies.mjs',
      'PreToolUse Bash|Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob protect-secrets.mjs',
      'PreToolUse Bash protect-main-branch.mjs',
      'PreToolUse Bash|Edit|Write|MultiEdit|NotebookEdit protect-migrations.mjs',
      'PostToolUse Edit|Write|MultiEdit lint-edited-file.mjs',
      'Stop  typecheck-on-stop.mjs',
    ]);
  });

  it('i tre hook di protezione bloccano anche se si rompono', () => {
    for (const group of settings.hooks.PreToolUse) for (const hook of group.hooks) expect(hook.onFailure).toBe('block');
  });
});

describe('permessi', () => {
  it('nessun comando senza conferma tocca produzione, segreti, tag, main o cancellazioni', () => {
    const dangerous = /deploy|--remote|secret|wrangler|tag|main|--force|-f\b|reset|clean|rm |checkout|restore|desktop:dev:online|seed|gh api|npm ci|npm install|npm run build\)/;
    for (const rule of allow.filter((rule) => !rule.startsWith('Bash(git push') && !rule.startsWith('Bash(npm ci'))) expect(rule).not.toMatch(dangerous);
  });

  it('npm ci senza conferma solo con --ignore-scripts, come nella CI, e senza aggiunte', () => {
    // Regole esatte, senza *: niente argomenti in più (es. --ignore-scripts=false) né altri comandi.
    expect(allow.filter((rule) => /\bnpm\s+(ci|cit|install-ci-test|i|install|add|it|install-test|rebuild)\b/.test(rule))).toEqual([
      'Bash(npm ci --ignore-scripts --no-audit --no-fund)',
      'Bash(npm ci --ignore-scripts --prefix server --no-audit --no-fund)',
    ]);
  });

  it('i push senza conferma vanno solo sui branch claude/*', () => {
    expect(allow.filter((rule) => rule.startsWith('Bash(git push'))).toEqual(['Bash(git push origin claude/*)', 'Bash(git push -u origin claude/*)']);
  });

  it('restano con conferma deploy, comandi online, segreti e app sui dati veri', () => {
    for (const rule of [
      'Bash(npm run deploy*)',
      'Bash(npx wrangler deploy*)',
      'Bash(npm run db:migrate:remote*)',
      'Bash(npx wrangler d1 * --remote*)',
      'Bash(npx wrangler secret*)',
      'Bash(npm run desktop:dev:online*)',
    ]) {
      expect(ask).toContain(rule);
    }
  });

  it('restano vietati i push su main, i push forzati e i file segreti', () => {
    for (const rule of ['Bash(git push * main)', 'Bash(git push --force*)', 'Bash(git push -f*)', 'Read(**/.env.production)', 'Edit(**/.dev.vars)']) expect(deny).toContain(rule);
  });

  it('nessuna regola su tag o release resta solo da confermare: sono vietate', () => {
    for (const rule of ask) expect(rule).not.toMatch(/tag|release/);
  });

  it('nessuna regola è sia consentita sia da confermare o vietata', () => {
    for (const rule of allow) {
      expect(ask).not.toContain(rule);
      expect(deny).not.toContain(rule);
    }
  });
});

// Modello semplificato del confronto di una regola `Bash(…)` con un comando: `*` vale qualunque testo, anche vuoto,
// e la regola deve coprire tutto il comando. Non riproduce la divisione dei comandi composti, le assegnazioni
// in testa né i wrapper di Claude Code: controlla un comando alla volta. La prova dal vivo resta necessaria.
const bashPattern = (rule) => /^Bash\((.*)\)$/.exec(rule)?.[1];
const matches = (rule, command) => {
  const pattern = bashPattern(rule);
  if (pattern === undefined) return false;
  const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}$`, 's').test(command);
};
const deniedBy = (command) => deny.filter((rule) => matches(rule, command));
const allowedBy = (command) => allow.filter((rule) => matches(rule, command));

describe('tag e release vietati all\'agente (decisione 8 della spec firma-rilascio)', () => {
  it.each([
    'git tag v1.2.3',
    'git tag',
    'git tag -l',
    'git tag -a v1.2.3 -m "Versione 1.2.3"',
    'git tag -d v1.2.3',
    'git -C /tmp/repo tag v1.2.3',
    'git push origin v1.2.3',
    'git push -u origin v1.2.3',
    'git push --tags',
    'git push origin --tags',
    'git push --follow-tags',
    'git push origin claude/x --follow-tags',
    'git push origin refs/tags/v1.2.3',
    'git push origin HEAD:refs/tags/v1.2.3',
    'git push origin :refs/tags/v1.2.3',
    'git push origin tag v1.2.3',
    'git push --delete origin tag v1.2.3',
    'git -C /tmp/repo push --tags',
    'git -C /tmp/repo push --follow-tags',
    'git -C /tmp/repo push origin v1.2.3',
    'git -C /tmp/repo push origin refs/tags/v1.2.3',
    // Abbreviazioni delle opzioni lunghe, che git accetta.
    'git push origin claude/x --tag',
    'git push --ta',
    'git push origin claude/x --follow',
    'git -C /tmp/repo push --foll',
    // Tag creati senza git tag.
    'git update-ref refs/tags/v1.2.3 HEAD',
    'git -C /tmp/repo update-ref refs/tags/v1.2.3 HEAD',
    'gh release create v1.2.3 installer.exe',
    'gh release delete v1.2.3 --yes',
    'gh release delete-asset v1.2.3 installer.exe',
    'gh release edit v1.2.3 --draft=false',
    'gh release upload v1.2.3 installer.exe --clobber',
    'gh api repos/Gnuccaria/race-control-dashboard/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123',
    'gh api repos/Gnuccaria/race-control-dashboard/git/refs -F ref=refs/tags/v1.2.3 -F sha=abc123',
    'gh api -X POST repos/Gnuccaria/race-control-dashboard/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123',
    'gh api -X PATCH repos/Gnuccaria/race-control-dashboard/git/refs/tags/v1.2.3 -f sha=abc123 -F force=true',
    'gh api repos/Gnuccaria/race-control-dashboard/git/refs/tags/v1.2.3 -X DELETE',
    'gh api --method DELETE repos/Gnuccaria/race-control-dashboard/git/refs/tags/v1.2.3',
    'gh api --method=PATCH repos/Gnuccaria/race-control-dashboard/git/refs/tags/v1.2.3 -f sha=abc123',
    'gh api repos/Gnuccaria/race-control-dashboard/git/tags -f tag=v1.2.3 -f message=x -f object=abc123 -f type=commit',
    'gh api -X POST repos/Gnuccaria/race-control-dashboard/git/tags -f tag=v1.2.3',
    'gh api repos/Gnuccaria/race-control-dashboard/releases -f tag_name=v1.2.3',
    'gh api -X POST repos/Gnuccaria/race-control-dashboard/releases -f tag_name=v1.2.3',
    'gh api -X PATCH repos/Gnuccaria/race-control-dashboard/releases/123 -f draft=false',
    'gh api repos/Gnuccaria/race-control-dashboard/releases/123 --method PATCH -f name=x',
    'gh api -X DELETE repos/Gnuccaria/race-control-dashboard/releases/123',
    'gh api -X DELETE repos/Gnuccaria/race-control-dashboard/releases/assets/456',
  ])('vietato: %s', (command) => {
    expect(deniedBy(command)).not.toEqual([]);
  });

  it.each(['git push origin claude/modest-dirac-h46qa3', 'git push -u origin claude/modest-dirac-h46qa3'])('push sul branch claude/*, consentito e non vietato: %s', (command) => {
    expect(allowedBy(command)).not.toEqual([]);
    expect(deniedBy(command)).toEqual([]);
  });

  it.each([
    // Apertura e aggiornamento della PR come nella skill /task, anche con un testo che parla di tag e release.
    'gh api repos/Gnuccaria/race-control-dashboard/pulls -f title="Tag vietati" -f head=claude/x -f base=main -f body="I tag v1.2.3 e le release li crea Niko: git tag v1.2.3"',
    'gh api repos/Gnuccaria/race-control-dashboard/pulls -f title=Titolo -f head=claude/x -f base=main -F body=@/tmp/descrizione.md',
    'gh api -X PATCH repos/Gnuccaria/race-control-dashboard/pulls/17 -f body="Testo sulle release e sui tag"',
    // Con la descrizione in un file, come nella skill /task, anche se parla di /releases, tag_name= o git/refs.
    'gh api -X PATCH repos/Gnuccaria/race-control-dashboard/pulls/17 -F body=@/tmp/descrizione.md',
    'gh api repos/Gnuccaria/race-control-dashboard/pulls -f title="Firma delle release" -f head=claude/x -f base=main -F body=@/tmp/descrizione.md',
    'gh api "repos/Gnuccaria/race-control-dashboard/pulls?head=Gnuccaria:claude/x&state=all"',
    // Letture di tag e release.
    'gh api repos/Gnuccaria/race-control-dashboard/releases',
    'gh api repos/Gnuccaria/race-control-dashboard/releases/latest',
    'gh api -X GET repos/Gnuccaria/race-control-dashboard/releases -f per_page=100',
    'gh api repos/Gnuccaria/race-control-dashboard/git/refs/tags',
    'gh api repos/Gnuccaria/race-control-dashboard/git/matching-refs/tags/v1',
    'gh api repos/Gnuccaria/race-control-dashboard/tags',
    'gh release list',
    'gh release view v1.0.1',
    'git ls-remote --tags origin',
    // Comandi git normali che contengono le stesse parole.
    'git log --oneline v1.0.1..HEAD',
    'git fetch origin main',
  ])('non vietato: %s', (command) => {
    expect(deniedBy(command)).toEqual([]);
  });
});
