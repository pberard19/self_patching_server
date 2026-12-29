# self_patching_server

Demonstrate shift left principles with a dummy server.

Security upkeep competes with feature work for both people and coding agents. This repo is a
proof of concept for shrinking that burden: known vulnerabilities should get patched, tested and
merged without anyone stepping in, so attention can go to the interesting work.

Two ideas carry it:

1. **Patch automatically.** Every fix that passes the checks merges itself.
2. **Test well enough to trust that.** Tests run the real server, so a bad update fails before it merges.

Automatic updates can also deliver a hijacked package, so automated supply chain checks sit
alongside the patching. They exist to make automatic patching safe, not to replace it.

## Status

| Phase | What it adds | State |
|---|---|---|
| 1 | Server, tests, pinned toolchain, CI | Done |
| 2 | Secret scanning before commit and in CI | Done |
| 3 | Merge gates for new and vulnerable packages | Done |
| 4 | Automatic patching and merging | Done |
| 5 | Repair of patches that fail their tests | Planned |
| 6 | Feature PRs that exercise the automation | In progress |
| 7 | Local Docker image | Later |

[SPEC.md](SPEC.md) has the full design.

## Run it

Install [mise](https://mise.jdx.dev/getting-started.html), which provides the exact Node and npm
versions, then:

```sh
mise trust && mise install
mise x -- npm ci
mise x -- npm test
mise x -- npm start
```

The server listens on <http://127.0.0.1:3000>. Set `PORT` to change the port. If you
[activate mise](https://mise.jdx.dev/getting-started.html#activate-mise) in your shell, you can drop
the `mise x --` prefix.

```sh
curl http://127.0.0.1:3000/quotes
curl -X POST http://127.0.0.1:3000/quotes \
  -H 'content-type: application/json' \
  -d '{"text":"Hello","author":"Me"}'
```

Each client can make 100 requests a minute, then gets a `429` until the time in `Retry-After` has
passed. `/health` has no limit. Clients are told apart by IP address and counts are kept in memory, so
they reset when the server restarts.

## How a patch lands

1. Dependabot opens a pull request. Security fixes come as soon as an advisory does, and routine
   updates come as one daily batch.
2. The [checks](#what-a-pull-request-must-pass) run. A workflow turns on auto-merge for npm patches and
   minors.
3. If the new version is under 3 days old, `release-age` stays red. A daily job runs it again until it
   passes.
4. GitHub merges the pull request. Nobody has to do anything.

Major versions and GitHub Actions updates wait for Pat. The daily job also tests `main`, scans it with
`npm audit` and Grype, and keeps one issue listing whatever automation couldn't fix.

GitHub turns off scheduled workflows in public repos after 60 days without activity. If that happens,
turn the Daily workflow back on in the Actions tab.

## Secrets

This repo needs no credentials. `npm ci` also turns on a pre-commit hook that scans staged changes with
[Betterleaks](https://github.com/betterleaks/betterleaks) and blocks the commit if it finds a secret
or can't run. CI scans every commit again, because `git commit --no-verify` skips the hook.

If a secret does get pushed, treat it as stolen, because this repo is public. **Revoke it first**, then
clean up the history. Deleting it in a new commit isn't enough.

## The 3-day wait

`min-release-age=3` in [.npmrc](.npmrc) stops npm from choosing a version published in the last three
days. This is a decision, not a law, and that number is the lever:

- **Longer** lowers the chance of installing a hijacked release before someone notices it.
- **Shorter** closes known vulnerabilities sooner.

Three days suits a server that only runs locally. An internet-facing service might choose
differently, especially for security fixes. The setting covers commands that choose versions, such as
`npm install`. `npm ci` installs what the lockfile says, so CI runs
[a script](scripts/check-release-age.js) that applies the same number to every package a pull request
adds or changes.

If a fix can't wait, add `min-release-age-exclude[]=package-name` to `.npmrc` in the same pull request.
Pat has to approve that change.

## What a pull request must pass

| Check | Blocks |
|---|---|
| `test` | Anything that breaks the server |
| `secrets` | A secret in any commit |
| `release-age` | Packages under 3 days old, and lockfile entries that don't match the npm registry |
| `new-vulnerabilities` | Adding a package version with a known vulnerability |
| `signatures` | Packages with a missing or invalid registry signature |

Pat also approves every change outside `package.json` and `package-lock.json`. That exception, set in
[CODEOWNERS](.github/CODEOWNERS), is what lets routine updates merge without anyone stepping in.
