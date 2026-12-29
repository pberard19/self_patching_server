// Turns the daily scan results into one Markdown report. Prints nothing if all is well.
//
// Usage: node scripts/daily-report.js <folder with audit.json, grype.json and outdated.json>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function buildReport({ audit, grype, outdated }) {
  // A failed `npm audit` prints an error object. Without this it would look like good news.
  if (!audit.vulnerabilities) throw new Error(`npm audit failed: ${JSON.stringify(audit.error ?? audit)}`);

  const vulnerable = Object.values(audit.vulnerabilities).map(({ name, severity, fixAvailable, via }) => {
    // `via` holds advisories, or the names of vulnerable packages further down.
    const causes = via.map((cause) => (cause.url ? `[${cause.title}](${cause.url})` : `through ${cause}`));
    return `- **${name}** (${severity}, ${fixAvailable ? 'fix available' : 'no fix yet'}): ${causes.join('; ')}`;
  });

  const grypeOnly = grype.matches
    .filter(({ artifact }) => !audit.vulnerabilities[artifact.name])
    .map(
      ({ artifact, vulnerability: { id, severity, fix } }) =>
        `- **${artifact.name}@${artifact.version}** (${severity.toLowerCase()}, ${fix?.versions?.length ? `fixed in ${fix.versions.join(', ')}` : 'no fix yet'}): ${id}`,
    );

  const tools = Object.values(outdated).map(({ name, requested, bump }) => `- **${name}**: ${requested} to ${bump}`);

  return [
    ['Vulnerable npm packages', vulnerable],
    ['Found only by Grype', grypeOnly],
    ['Tools to update in mise.toml', tools],
  ]
    .filter(([, lines]) => lines.length > 0)
    .map(([heading, lines]) => `## ${heading}\n\n${lines.join('\n')}\n`)
    .join('\n');
}

if (import.meta.main) {
  const read = (name) => JSON.parse(readFileSync(join(process.argv[2], `${name}.json`), 'utf8'));
  process.stdout.write(buildReport({ audit: read('audit'), grype: read('grype'), outdated: read('outdated') }));
}
