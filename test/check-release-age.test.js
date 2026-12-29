import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { changedPackages, findProblem, readPolicy } from '../scripts/check-release-age.js';

const now = Date.parse('2030-01-10T00:00:00Z');
const policy = { days: 3, exclude: [] };
const pkg = { name: 'left', version: '1.0.0', resolved: 'https://registry.npmjs.org/left.tgz', integrity: 'sha512-a' };
const metadata = (published) => ({
  versions: { '1.0.0': { dist: { tarball: pkg.resolved, integrity: pkg.integrity } } },
  time: { '1.0.0': published },
});

test('accepts a package once the wait is over, and not a second before', () => {
  assert.equal(findProblem(pkg, metadata('2030-01-07T00:00:00Z'), policy, now), undefined);
  assert.match(findProblem(pkg, metadata('2030-01-07T00:00:01Z'), policy, now), /too new, wait until 2030-01-10T00:00:01/);
});

test('rejects a package when its age cannot be proved', () => {
  assert.match(findProblem(pkg, metadata(undefined), policy, now), /no publish date/);
  assert.match(findProblem(pkg, {}, policy, now), /not on the npm registry/);
});

test('rejects a lockfile entry that points somewhere other than the registry copy', () => {
  const old = metadata('2020-01-01T00:00:00Z');
  for (const change of [{ resolved: 'https://evil.example/left.tgz' }, { integrity: 'sha512-b' }, { integrity: undefined }]) {
    assert.match(findProblem({ ...pkg, ...change }, old, policy, now), /does not match/);
  }
});

test('an exclusion skips the wait, but not the registry match', () => {
  const urgent = { days: 3, exclude: ['le*'] };
  const fresh = metadata('2030-01-09T00:00:00Z');
  assert.equal(findProblem(pkg, fresh, urgent, now), undefined);
  assert.match(findProblem({ ...pkg, integrity: 'sha512-b' }, fresh, urgent, now), /does not match/);
});

test('finds direct, nested and aliased packages that changed', () => {
  const base = { packages: { '': {}, 'node_modules/same': { version: '1.0.0' }, 'node_modules/a': { version: '1.0.0' } } };
  const head = {
    packages: {
      '': {},
      'node_modules/same': { version: '1.0.0' },
      'node_modules/a': { version: '1.0.1' },
      'node_modules/a/node_modules/@scope/b': { version: '2.0.0' },
      'node_modules/alias': { name: 'real', version: '3.0.0' },
      'node_modules/a/node_modules/bundled': { version: '1.0.0', inBundle: true },
    },
  };
  assert.deepEqual(
    changedPackages(base, head).map(({ name, version }) => `${name}@${version}`),
    ['a@1.0.1', '@scope/b@2.0.0', 'real@3.0.0'],
  );
  assert.equal(changedPackages({}, head).length, 4);
});

test('reads the wait and its exceptions from .npmrc', () => {
  assert.deepEqual(readPolicy('# note\nmin-release-age=3\nmin-release-age-exclude[]=@me/*\n'), {
    days: 3,
    exclude: ['@me/*'],
  });
  for (const npmrc of ['', 'min-release-age=', 'min-release-age=soon', '# min-release-age=3']) {
    assert.throws(() => readPolicy(npmrc), /must set min-release-age/);
  }
});

test('the command passes when the lockfile did not change, and fails on an unknown branch', () => {
  const repo = mkdtempSync(join(tmpdir(), 'release-age-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const run = (command, ...args) => spawnSync(command, args, { cwd: repo, encoding: 'utf8', env });
  try {
    copyFileSync('package-lock.json', join(repo, 'package-lock.json'));
    writeFileSync(join(repo, '.npmrc'), 'min-release-age=3\n');
    run('git', 'init', '-q');
    run('git', 'add', '.');
    run('git', '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
    const script = resolve('scripts/check-release-age.js');
    const same = run(process.execPath, script, 'HEAD');
    assert.equal(same.status, 0, same.stderr);
    assert.match(same.stdout, /Checked 0 new or changed packages/);
    assert.notEqual(run(process.execPath, script, 'no-such-branch').status, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
