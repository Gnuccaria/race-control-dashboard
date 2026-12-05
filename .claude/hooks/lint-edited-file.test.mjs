// Test dell'hook di lint dopo le modifiche: quali file si controllano, come si riassume l'esito, l'hook come
// processo su un file vero del progetto (con errori, con soli avvisi, pulito) e il tempo per file.
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { fileToLint, HOOK_PATH, summarizeLintResults } from './lint-edited-file.mjs';

const P = '/p';
const CONTEXT = { cwd: P, projectDir: P };

describe('quali file si controllano', () => {
  it.each([
    ['Edit di un .ts', 'Edit', `${P}/src/a.ts`, 'src/a.ts'],
    ['Write di un .tsx', 'Write', `${P}/site/src/Pagina.tsx`, 'site/src/Pagina.tsx'],
    ['MultiEdit nel server', 'MultiEdit', `${P}/server/src/app.ts`, 'server/src/app.ts'],
    ['percorso relativo', 'Edit', 'shared/valueRules.ts', 'shared/valueRules.ts'],
    ['file .md', 'Edit', `${P}/README.md`, null],
    ['file .sql', 'Write', `${P}/server/migrations/0036_x.sql`, null],
    ['file .mjs (nessuna regola in eslint.config.js)', 'Edit', `${P}/.claude/hooks/x.mjs`, null],
    ['fuori dal progetto', 'Write', '/tmp/x.ts', null],
    ['dentro node_modules', 'Edit', `${P}/node_modules/x/index.ts`, null],
    ['strumento di lettura', 'Read', `${P}/src/a.ts`, null],
    ['Bash', 'Bash', undefined, null],
  ])('%s', (_name, tool, filePath, expected) => {
    expect(fileToLint(tool, { file_path: filePath }, CONTEXT)).toBe(expected);
  });
});

describe('riassunto dell\'esito di eslint', () => {
  it('conta errori e avvisi e indica riga, colonna e regola', () => {
    const summary = summarizeLintResults(
      [{ messages: [{ severity: 2, line: 3, column: 7, message: "'x' is assigned a value but never used.", ruleId: '@typescript-eslint/no-unused-vars' }, { severity: 1, line: 9, column: 1, message: 'Fast refresh…', ruleId: 'react-refresh/only-export-components' }] }],
      'src/a.ts',
    );
    expect(summary).toMatchObject({ errorCount: 1, warningCount: 1 });
    expect(summary.text).toContain("src/a.ts:3:7  errore  'x' is assigned a value but never used.  (@typescript-eslint/no-unused-vars)");
    expect(summary.text).toContain('src/a.ts:9:1  avviso');
  });

  it('oltre 30 messaggi riporta solo il numero dei restanti', () => {
    const messages = Array.from({ length: 35 }, (_, index) => ({ severity: 2, line: index, column: 1, message: 'm', ruleId: 'r' }));
    expect(summarizeLintResults([{ messages }], 'a.ts').text).toMatch(/… e altri 5$/);
  });
});

describe('hook come processo, su un file vero del progetto', () => {
  const projectDir = join(dirname(HOOK_PATH), '..', '..');
  const relativePath = `.claude/hooks/tmp-lint-hook-${process.pid}.ts`;
  const filePath = join(projectDir, relativePath);
  afterEach(() => rmSync(filePath, { force: true }));
  const runHook = () =>
    spawnSync('node', [HOOK_PATH], {
      input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath }, cwd: projectDir }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    });

  it('con un errore esce con 2 e lo restituisce su stderr, con il tempo impiegato', () => {
    writeFileSync(filePath, 'export function f() {\n  const inutile = 1;\n  return 2;\n}\n');
    const started = performance.now();
    const result = runHook();
    console.info(`Hook di lint: ${((performance.now() - started) / 1000).toFixed(2)} s per un file`);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/1 errore, 0 avvisi/);
    expect(result.stderr).toContain(`${relativePath}:2:9  errore`);
    expect(result.stderr).toContain('no-unused-vars');
  });

  it('con un file pulito esce con 0 senza messaggi', () => {
    writeFileSync(filePath, 'export const doubled = (value: number) => value * 2;\n');
    const result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
  });

  it('per un file non controllato (Markdown) esce subito con 0', () => {
    const result = spawnSync('node', [HOOK_PATH], { input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(projectDir, 'README.md') }, cwd: projectDir }), encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
  });
});
