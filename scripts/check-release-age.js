// Fails if package-lock.json adds or changes a package that is too new, or that
// doesn't match the npm registry. Needed because `npm ci` ignores min-release-age.
//
// Usage: node scripts/check-release-age.js [base-ref]    (default: origin/main)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';

const DAY = 24 * 60 * 60 * 1000;

/** Read the wait and its exceptions from .npmrc, so that they are set in one place. */
export function readPolicy(npmrc) {
  const exclude = [];
  let days;
  for (const line of npmrc.split('\n')) {
    const [, key, value] = line.match(/^\s*([\w-]+(?:\[\])?)\s*=\s*(.*?)\s*$/) ?? [];
    if (key === 'min-release-age') days = value === '' ? NaN : Number(value);
    if (key === 'min-release-age-exclude[]' || key === 'min-release-age-exclude') exclude.push(value);
  }
  if (!(days >= 0)) throw new Error('.npmrc must set min-release-age to a number of days');
  return { days, exclude };
}

const packagesIn = (lockfile) =>
  Object.entries(lockfile.packages ?? {})
    // The root project has no path. Bundled packages ship inside their parent's tarball.
    .filter(([path, entry]) => path && !entry.link && !entry.inBundle)
    .map(([path, entry]) => ({
      // `name` is only present when an alias hides the real package name.
      name: entry.name ?? path.split('node_modules/').at(-1),
      version: entry.version,
      resolved: entry.resolved,
      integrity: entry.integrity,
    }));

/** List the packages that are new or different in `head`, without duplicates. */
export function changedPackages(base, head) {
  const known = new Set(packagesIn(base).map((pkg) => JSON.stringify(pkg)));
  const changed = new Map(packagesIn(head).map((pkg) => [JSON.stringify(pkg), pkg]));
  return [...changed].filter(([key]) => !known.has(key)).map(([, pkg]) => pkg);
}

/** Return the reason to reject a package, or undefined if it is fine. */
export function findProblem(pkg, metadata, { days, exclude }, now = Date.now()) {
  const dist = metadata.versions?.[pkg.version]?.dist;
  if (!dist) return 'this version is not on the npm registry';
  if (!pkg.integrity || pkg.integrity !== dist.integrity || pkg.resolved !== dist.tarball) {
    return 'the lockfile entry does not match the npm registry';
  }
  if (exclude.some((pattern) => matchesGlob(pkg.name, pattern))) return undefined;

  const published = Date.parse(metadata.time?.[pkg.version]);
  if (Number.isNaN(published)) return 'the registry gives no publish date';
  const ready = published + days * DAY;
  return now < ready ? `too new, wait until ${new Date(ready).toISOString()}` : undefined;
}

async function fetchMetadata(name) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error(`The npm registry returned ${response.status} for ${name}`);
  return response.json();
}

if (import.meta.main) {
  const baseRef = process.argv[2] ?? 'origin/main';
  // An empty result means that the base branch has no lockfile yet, so everything is new.
  const hasBase = execFileSync('git', ['ls-tree', '--name-only', baseRef, 'package-lock.json'], { encoding: 'utf8' });
  const base = hasBase
    ? execFileSync('git', ['show', `${baseRef}:package-lock.json`], { encoding: 'utf8', maxBuffer: 2 ** 28 })
    : '{}';
  const policy = readPolicy(readFileSync('.npmrc', 'utf8'));
  const changed = changedPackages(JSON.parse(base), JSON.parse(readFileSync('package-lock.json', 'utf8')));

  const problems = await Promise.all(
    changed.map(async (pkg) => findProblem(pkg, await fetchMetadata(pkg.name), policy)),
  );
  for (const [index, pkg] of changed.entries()) {
    const problem = problems[index];
    console.log(`${problem ? 'FAIL' : 'ok  '} ${pkg.name}@${pkg.version}${problem ? `: ${problem}` : ''}`);
    if (problem) process.exitCode = 1;
  }
  console.log(`Checked ${changed.length} new or changed packages against a ${policy.days}-day wait.`);
}
