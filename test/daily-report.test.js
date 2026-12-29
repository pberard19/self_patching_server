import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readPolicy } from '../scripts/check-release-age.js';
import { buildReport } from '../scripts/daily-report.js';

const clean = { audit: { vulnerabilities: {} }, grype: { matches: [] }, outdated: {} };
const advisory = { title: 'Bad thing', url: 'https://github.com/advisories/GHSA-1' };

test('says nothing when there is nothing to do', () => {
  assert.equal(buildReport(clean), '');
});

test('lists each vulnerable package once, with its cause and whether a fix exists', () => {
  const report = buildReport({
    audit: {
      vulnerabilities: {
        deep: { name: 'deep', severity: 'high', fixAvailable: false, via: [advisory] },
        top: { name: 'top', severity: 'high', fixAvailable: true, via: ['deep'] },
      },
    },
    grype: {
      matches: [
        { artifact: { name: 'deep', version: '1.0.0' }, vulnerability: { id: 'GHSA-1', severity: 'High', fix: {} } },
        { artifact: { name: 'other', version: '2.0.0' }, vulnerability: { id: 'GHSA-2', severity: 'Low', fix: { versions: ['2.0.1'] } } },
      ],
    },
    outdated: { node: { name: 'node', requested: '26.15.0', bump: '26.15.1' } },
  });
  assert.match(report, /\*\*deep\*\* \(high, no fix yet\): \[Bad thing\]\(https:\/\/github\.com\/advisories\/GHSA-1\)/);
  assert.match(report, /\*\*top\*\* \(high, fix available\): through deep/);
  assert.match(report, /\*\*other@2\.0\.0\*\* \(low, fixed in 2\.0\.1\): GHSA-2/);
  assert.match(report, /\*\*node\*\*: 26\.15\.0 to 26\.15\.1/);
  assert.equal(report.match(/GHSA-1/g).length, 1);
});

test('fails instead of reporting good news when npm audit itself failed', () => {
  assert.throws(() => buildReport({ ...clean, audit: { error: { code: 'ENOTFOUND' } } }), /npm audit failed.*ENOTFOUND/);
});

test('the command reads the scan folder', () => {
  const folder = mkdtempSync(join(tmpdir(), 'daily-report-'));
  try {
    for (const [name, content] of Object.entries(clean)) {
      writeFileSync(join(folder, `${name}.json`), JSON.stringify(content));
    }
    const result = spawnSync(process.execPath, ['scripts/daily-report.js', folder], { encoding: 'utf8' });
    assert.deepEqual([result.status, result.stdout], [0, ''], result.stderr);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('Dependabot waits as many days as .npmrc says', () => {
  const { days } = readPolicy(readFileSync('.npmrc', 'utf8'));
  const waits = [...readFileSync('.github/dependabot.yml', 'utf8').matchAll(/default-days: (\d+)/g)];
  assert.deepEqual(waits.map(([, wait]) => Number(wait)), [days, days]);
});
