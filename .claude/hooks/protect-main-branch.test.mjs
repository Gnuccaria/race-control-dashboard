// Test dell'hook dei push su main, dei tag e delle release: si lancia l'hook come processo, come fa Claude Code,
// dentro un repository git temporaneo con main, un branch claude/*, due worktree (uno su main, uno con upstream
// origin/main) e due tag locali (v1.0.0 e prova, senza v).
// Si lanciano con `npm run test:all` / `npm run check`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const HOOK_PATH = join(dirname(fileURLToPath(import.meta.url)), 'protect-main-branch.mjs');
const REPO = 'repos/Gnuccaria/race-control-dashboard';

const root = mkdtempSync(join(tmpdir(), 'push-main-'));
const repo = join(root, 'repo');
const mainWorktree = join(root, 'wt-main');
const upstreamMainWorktree = join(root, 'wt-upstream-main');
// Senza la configurazione git di chi lancia i test (push.followTags, firme GPG…), che cambierebbe gli esiti.
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', cwd, ...args], { stdio: 'ignore', env: GIT_ENV });

beforeAll(() => {
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { env: GIT_ENV });
  writeFileSync(join(repo, 'leggimi.md'), 'x');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'base');
  git(repo, 'remote', 'add', 'origin', join(root, 'remoto.git'));
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'update-ref', 'refs/remotes/origin/claude/x', 'HEAD');
  git(repo, 'tag', 'v1.0.0');
  git(repo, 'tag', '-a', 'prova', '-m', 'tag senza v');
  git(repo, 'branch', 'upstream-main');
  git(repo, 'branch', '--set-upstream-to=origin/main', 'upstream-main');
  git(repo, 'checkout', '-q', '-b', 'claude/x');
  git(repo, 'branch', '--set-upstream-to=origin/claude/x', 'claude/x');
  git(repo, 'worktree', 'add', '-q', mainWorktree, 'main');
  git(repo, 'worktree', 'add', '-q', upstreamMainWorktree, 'upstream-main');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const runHook = (command, cwd = repo, toolName = 'Bash') =>
  spawnSync('node', [HOOK_PATH], { input: JSON.stringify({ tool_name: toolName, tool_input: { command }, cwd }), encoding: 'utf8', env: GIT_ENV });

// [comando, cartella (facoltativa)]
const MAIN_BLOCKED = [
  ['git push origin main'],
  ['git push -u origin main'],
  ['git push origin claude/x:main'],
  ['git push origin HEAD:main'],
  ['git push origin @:main'],
  ['git push origin HEAD:refs/heads/main'],
  ['git push origin refs/heads/main'],
  ['git push origin +claude/x:main'],
  ['git push --force origin main'],
  ['git push -f origin claude/x:main'],
  ['git push --force-with-lease origin main'],
  ['git push origin --delete main'],
  ['git push origin :main'],
  ['git push --all origin'],
  ['git push --mirror origin'],
  ['git push --branches origin'],
  ['git push', mainWorktree],
  ['git push origin', mainWorktree],
  ['git push -u origin HEAD', mainWorktree],
  ['git push', upstreamMainWorktree],
  [`cd ${mainWorktree} && git push`],
  [`git -C ${mainWorktree} push`],
  ['git status && git push origin main'],
  ['FORCE=1 git push origin main'],
  ['git push --al origin'],
  ['git push --mirr origin'],
  ['git push --bran origin'],
  ["bash -c 'git push origin main'"],
  ['env git push origin main'],
];

const TAGS_BLOCKED = [
  ['git tag v2.0.0'],
  ['git tag -a v2.0.0 -m "Versione 2.0.0"'],
  ['git tag -s v2.0.0'],
  ['git tag -f v1.0.0'],
  ['git tag -d v1.0.0'],
  ['git tag --delete prova'],
  [`git -C ${repo} tag v2.0.0`],
  ['git status; git tag v2.0.0'],
  ['git push --tags'],
  ['git push origin --tags'],
  ['git push --follow-tags'],
  ['git push origin claude/x --follow-tags'],
  ['git -c push.followTags=true push origin claude/x'],
  ['git push origin refs/tags/v1.0.0'],
  ['git push origin HEAD:refs/tags/v9.9.9'],
  ['git push origin claude/x:refs/tags/v9.9.9'],
  ['git push origin :refs/tags/v1.0.0'],
  ['git push origin tag v1.0.0'],
  ['git push origin v1.0.0'],
  ['git push -u origin v1.0.0'],
  ['git push origin +v1.0.0'],
  ['git push origin prova'],
  ['git push origin claude/x v1.0.0'],
  ['git push origin --delete v1.0.0'],
  ['git push origin v1.0.0:v1.0.0'],
  [`git -C ${repo} push --tags`],
  [`cd ${repo} && git push origin prova`],
  // Abbreviazioni delle opzioni lunghe, che git accetta.
  ['git push origin claude/x --tag'],
  ['git push --ta'],
  ['git push origin claude/x --follow'],
  ['git push --foll origin claude/x'],
  ['git -c push.followTags=false -c push.followTags=true push origin claude/x'],
  ['git -c push.followTags push origin claude/x'],
  // --sort, --format e --column non mettono git tag in modalità elenco.
  ['git tag --sort=refname v9.9.9'],
  ['git tag --format=%(refname) v9.9.9'],
  // Tag creati senza git tag.
  ['git update-ref refs/tags/v9.9.9 HEAD'],
  [`git -C ${repo} update-ref refs/tags/v9.9.9 HEAD`],
  // Dentro altri comandi.
  ['bash -c "git tag v9.9.9"'],
  ["sh -c 'git push --tags'"],
  ['bash -lc "git tag v9.9.9"'],
  ['eval "git tag v9.9.9"'],
  ['echo `git tag v9.9.9`'],
  ['echo "$(git tag v9.9.9)"'],
  ['env git tag v9.9.9'],
  ['env FOO=1 git tag v9.9.9'],
  ['command git tag v9.9.9'],
  ['nohup git push --tags'],
  ['timeout 30 git push --tags'],
  ['timeout -s KILL 30 git push --tags'],
  ['/usr/bin/git tag v9.9.9'],
];

const GITHUB_BLOCKED = [
  ['gh release create v1.2.3 installer.exe'],
  ['gh release delete v1.2.3 --yes'],
  ['gh release delete-asset v1.2.3 installer.exe'],
  ['gh release edit v1.2.3 --draft=false'],
  ['gh release upload v1.2.3 installer.exe --clobber'],
  ['gh release --repo Gnuccaria/race-control-dashboard create v1.2.3'],
  ['gh release -R Gnuccaria/race-control-dashboard upload v1.2.3 x.exe'],
  [`gh api ${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api ${REPO}/git/refs -F ref=refs/tags/v1.2.3 -F sha=abc123`],
  [`gh api ${REPO}/git/refs --raw-field ref=refs/tags/v1.2.3 --field sha=abc123`],
  [`gh api /${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api ${REPO}/git/refs --input ref.json`],
  [`gh api -X POST ${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api -XPOST ${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api -X post ${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api -X PATCH ${REPO}/git/refs/tags/v1.2.3 -f sha=abc123 -F force=true`],
  [`gh api ${REPO}/git/refs/tags/v1.2.3 -X DELETE`],
  [`gh api --method DELETE ${REPO}/git/refs/tags/v1.2.3`],
  [`gh api --method=PATCH ${REPO}/git/refs/tags/v1.2.3 -f sha=abc123`],
  [`gh api ${REPO}/git/tags -f tag=v1.2.3 -f message=x -f object=abc123 -f type=commit`],
  [`gh api ${REPO}/releases -f tag_name=v1.2.3`],
  ['gh api repos/{owner}/{repo}/releases -f tag_name=v1.2.3'],
  [`gh api ${REPO}/releases --input release.json`],
  [`gh api -X PATCH ${REPO}/releases/123 -f draft=false`],
  [`gh api -X DELETE ${REPO}/releases/assets/456`],
  [`gh api "https://uploads.github.com/${REPO}/releases/123/assets?name=x.exe" --input x.exe`],
  [`gh api https://api.github.com/${REPO}/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123`],
  ["gh api graphql -f query='mutation { createRef(input: {repositoryId: \"x\", name: \"refs/tags/v1\", oid: \"y\"}) { ref { name } } }'"],
  ['gh api graphql -F query=@mutazione.graphql'],
  ['gh api graphql --input richiesta.json'],
  ['gh api repositories/123456/git/refs -f ref=refs/tags/v1.2.3 -f sha=abc123'],
  ['env gh release create v1.2.3'],
  ["bash -c 'gh release create v1.2.3'"],
];

const ALLOWED = [
  ['git push'],
  ['git push origin claude/x'],
  ['git push -u origin claude/x'],
  ['git push origin HEAD'],
  ['git push origin claude/x:claude/x'],
  ['git push --force-with-lease origin claude/x'],
  ['git tag'],
  ['git tag -l'],
  ["git tag --list 'v*'"],
  ['git ls-remote --tags origin'],
  ['git log --oneline v1.0.0..HEAD'],
  ['git show v1.0.0'],
  ['git fetch origin main'],
  ['git status'],
  // Apertura e aggiornamento della PR come nella skill /task, anche con un testo che parla di tag, release e main.
  [`gh api ${REPO}/pulls -f title="Tag vietati" -f head=claude/x -f base=main -f body="Niko lancia: git tag v1.2.3; git push origin v1.2.3 && git push --tags"`],
  [`gh api ${REPO}/pulls -f title=Titolo -f head=claude/x -f base=main -f body='Righe:\ngit push origin main\ngit tag v1'`],
  [`gh api ${REPO}/pulls -f title=Titolo -f head=claude/x -f base=main -F body=@/tmp/descrizione.md`],
  [`gh api -X PATCH ${REPO}/pulls/17 -f body="Testo sulle release e sui tag"`],
  [`gh api "${REPO}/pulls?head=Gnuccaria:claude/x&state=all"`],
  // Letture di tag e release.
  [`gh api ${REPO}/releases`],
  [`gh api ${REPO}/releases/latest`],
  [`gh api -X GET ${REPO}/releases -f per_page=100`],
  [`gh api --method GET ${REPO}/git/refs/tags`],
  [`gh api ${REPO}/git/refs/tags`],
  [`gh api ${REPO}/git/matching-refs/tags/v1`],
  [`gh api ${REPO}/tags --jq '.[].name'`],
  ["gh api graphql -f query='query { repository(owner: \"x\", name: \"y\") { refs(refPrefix: \"refs/tags/\", first: 5) { nodes { name } } } }'"],
  ['gh release list'],
  ['gh release view v1.0.1'],
  ['gh release download v1.0.1'],
  // Commenti, redirect e comandi dentro bash -c che non toccano tag né main.
  ['git push origin claude/x # poi si apre la PR verso main'],
  ['git tag > /tmp/tag.txt'],
  ['git tag -l 2>&1'],
  ['git tag --sort=-creatordate -l'],
  ["bash -c 'git status && git push origin claude/x'"],
  ['timeout 60 git push -u origin claude/x'],
];

describe('push su main: bloccati (comportamento di prima)', () => {
  it.each(MAIN_BLOCKED)('%s', (command, cwd) => {
    const result = runHook(command, cwd);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Bloccato: .*main/);
    expect(result.stderr).toMatch(/Pull Request/);
  });
});

describe('tag: creazione e push bloccati', () => {
  it.each(TAGS_BLOCKED)('%s', (command, cwd) => {
    const result = runHook(command, cwd);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Bloccato: .*tag/);
    expect(result.stderr).toMatch(/li crea Niko dal suo PC/);
  });
});

describe('tag e release su GitHub: creazione e modifica bloccate', () => {
  it.each(GITHUB_BLOCKED)('%s', (command, cwd) => {
    const result = runHook(command, cwd);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Bloccato: .*(tag|release)/);
    expect(result.stderr).toMatch(/li crea Niko dal suo PC/);
  });
});

describe('consentiti', () => {
  it.each(ALLOWED)('%s', (command, cwd) => {
    const result = runHook(command, cwd);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('gli strumenti diversi da Bash non si controllano', () => {
    expect(runHook('git push origin main', repo, 'Read').status).toBe(0);
  });

  it("con un input illeggibile esce con 0, come l'hook dei segreti", () => {
    expect(spawnSync('node', [HOOK_PATH], { input: 'non json', encoding: 'utf8' }).status).toBe(0);
  });
});
