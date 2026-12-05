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
    for (const rule of allow.filter((rule) => !rule.startsWith('Bash(git push'))) expect(rule).not.toMatch(dangerous);
  });

  it('i push senza conferma vanno solo sui branch claude/*', () => {
    expect(allow.filter((rule) => rule.startsWith('Bash(git push'))).toEqual(['Bash(git push origin claude/*)', 'Bash(git push -u origin claude/*)']);
  });

  it('restano con conferma tag, deploy, comandi online, segreti e app sui dati veri', () => {
    for (const rule of [
      'Bash(git tag*)',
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

  it('nessuna regola è sia consentita sia da confermare o vietata', () => {
    for (const rule of allow) {
      expect(ask).not.toContain(rule);
      expect(deny).not.toContain(rule);
    }
  });
});
