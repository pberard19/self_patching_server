# Self-patching server

A toy Fastify server. The product is the repository around it: it should patch its own
dependencies with as little human or agent effort as possible. `SPEC.md` has the decisions
and phases.

## Commands

- `mise install`, then `npm ci`: set up. If `npm` is not version 12, run commands as `mise x -- npm ...`.
- `npm test`: all tests, with a 90% coverage floor. CI runs the same command.

## Rules

- Prefer automation to a manual step. If a control needs a person, say why in the PR.
- Every runtime dependency needs a test that fails when that dependency misbehaves. Auto-merge
  is only as safe as these tests.
- Test over real HTTP. Don't mock Fastify or its plugins.
- Think twice before adding a dependency. Prefer Node built-ins for tooling.
- This repo is public. Never commit a real credential, and generate fake ones at test time.
- Pin GitHub Actions to a full commit SHA with the version in a comment.

## Gotchas

- If the pre-commit hook blocks a commit, fix the cause. Don't skip it, and add `betterleaks:allow`
  only after Pat agrees that it is a false positive.
- `npm ci` ignores `min-release-age`; only commands that resolve versions, such as `npm install`, honour it.
- If `npm install` fails with `ETARGET ... with a date before`, the version is under 3 days old.
  Pick an older one. Don't remove the setting.
- A red `release-age` check on a fresh patch is expected. It passes once the package is old enough.
- Keep `devEngines.runtime` at `warn`. Dependabot runs npm on an older Node, and `error` breaks its audit.
- In `mise.toml`, npm must stay above node, or Node's bundled npm 11 is used.
