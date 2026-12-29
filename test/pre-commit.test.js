import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

let repo;

// Made up at run time, so that no token-shaped string is ever committed here.
const fakeToken = () => `ghp_${randomBytes(18).toString('hex')}`;

// When these tests run inside a git hook, git sets GIT_* variables that point at this repo.
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

const git = (args, env = {}) =>
  spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...cleanEnv, ...env } });

const commitFile = (name, content, env) => {
  writeFileSync(join(repo, name), content);
  git(['add', '.']);
  return git(['commit', '-m', 'test'], env);
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'pre-commit-'));
  git(['init', '-q']);
  git(['config', 'user.name', 'Test']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'commit.gpgsign', 'false']);
  git(['config', 'core.hooksPath', resolve('.githooks')]);
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

test('allows a commit without secrets', () => {
  const result = commitFile('config.js', 'export const port = 3000;\n');
  assert.equal(result.status, 0, result.stderr);
});

test('blocks a commit with a secret, without printing the secret', () => {
  const token = fakeToken();
  const result = commitFile('config.js', `export const token = '${token}';\n`);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /a secret was found/);
  assert.ok(!(result.stdout + result.stderr).includes(token));
  assert.notEqual(git(['rev-parse', '--verify', 'HEAD']).status, 0, 'nothing was committed');
});

test('blocks a secret in a file that git treats as binary', () => {
  writeFileSync(join(repo, '.gitattributes'), '*.dat binary\n');
  assert.notEqual(commitFile('config.dat', `token = '${fakeToken()}'\n`).status, 0);
});

test('blocks the commit when the scanner is missing', () => {
  const result = commitFile('config.js', 'export const port = 3000;\n', { PATH: '/usr/bin:/bin' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Betterleaks is not installed/);
});
