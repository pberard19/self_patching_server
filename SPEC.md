# Self-patching repo: spec

Status: phases 1 to 4 built and proven by the drill in section 9, 2026-12-29.

## 1. Goal

Show that a repository can carry most of its own security upkeep, so that people and coding agents can spend their attention on features.

The main bet is **automatic patching backed by tests strong enough to trust**:

1. Find vulnerable dependencies and fix them without a person.
2. Merge an update on its own when tests against the real server pass.
3. When a patch breaks something, have an agent attempt the repair before a person is asked.

Automatic patching can also deliver a hijacked package or merge a leak, so two automated protections support it:

4. Refuse versions that are too new to trust.
5. Stop secrets from reaching git.

**Rule for every control:** it must run by itself. A step that needs a person has to justify itself here, and section 6 lists the ones that remain.

A second goal is learning to work well with Claude. Section 8 covers that.

**Out of scope for now:** deployment, hosting, a Docker image (phase 7), a database, user accounts, and any real credential.

## 2. Decisions

| Decision | Choice | Why |
|---|---|---|
| Visibility | Public GitHub repo | Secret scanning, dependency review and enforced branch rules are free on public repos |
| Cost | Free tools only | Pat's requirement |
| Wait before trusting a release | 3 days, **including security fixes** | Freshly hijacked packages are usually caught within days. Nothing here is exposed, so waiting costs little |
| What "released" means | Merged to `main` | There is no deployment |
| Who approves | Pat, for everything except `package.json` and `package-lock.json` (`CODEOWNERS`) | Keeps Pat in charge of code and workflows while npm patches flow |
| Who merges | Patch and minor npm updates merge themselves. Majors go to the repair agent, then Pat | Majors may break behaviour on purpose |
| Update bot | Dependabot | Built into GitHub, so no third-party app gets write access |
| Language | Plain JavaScript (ES modules) | Fewer packages and no build step |

The wait is a setting, not a law. The README must explain it as a trade-off: a longer wait lowers the risk of installing malware and raises the time spent on a known bug. An internet-facing service might choose differently.

## 3. The application

A quotes API on Fastify, bound to `127.0.0.1`, with data held in memory.

| Route | Behaviour |
|---|---|
| `GET /health` | `200` and `{"status":"ok"}` |
| `GET /quotes` | List all quotes |
| `GET /quotes/:id` | One quote, or `404` |
| `POST /quotes` | Add a quote. `400` if the body is invalid |

Each client gets 100 requests a minute across all routes and unknown URLs, then `429`. `/health` is exempt.

Runtime dependencies at the start: `fastify` and `@fastify/helmet` (security headers). Each later feature arrives in its own small pull request, usually with one new dependency:

| Feature PR | Adds | State |
|---|---|---|
| Limit requests per client | `@fastify/rate-limit` | Done |
| Serve a small web page | `@fastify/static` | Planned |
| Shared validation rules | `zod` | Planned |

## 4. Toolchain

| Tool | Version | Purpose |
|---|---|---|
| Node.js | 26 (current LTS) | Runtime and built-in test runner |
| npm | 12, pinned | Blocks dependency install scripts by default. Node 26 still ships npm 11 |
| mise | pinned | Installs the same tool versions on macOS, Linux, WSL2 and CI |
| Betterleaks | 2, pinned | Secret scanning |
| Syft, Grype | pinned | Software inventory (SBOM), and a second opinion on vulnerabilities |

Nothing here depends on which computer Pat uses.

`.npmrc`:

```ini
min-release-age=3
strict-allow-scripts=true
save-exact=true
```

## 5. Controls

### 5.1 Secrets

| Layer | What it does | How it can fail |
|---|---|---|
| `.gitignore` | Keeps `.env` out of git | Only covers known file names |
| Pre-commit hook | Pipes `git diff --cached` into Betterleaks | Skipped by `--no-verify` |
| CI scan of every commit | Required check | Runs after the push, so the secret is already public |
| GitHub push protection | Rejects the push | Only knows supported token formats |

- The hook lives in `.githooks/`. A `prepare` script points git at it during `npm install`, so no hook package is needed.
- If Betterleaks is missing, the hook **blocks** the commit and says how to install it.
- Because the repo is public, any leaked secret counts as compromised. The README must say "revoke it first, then clean history".

### 5.2 Release-age gate

`scripts/check-release-age.js` compares `package-lock.json` with `main`. It fails if any added or changed package, direct or transitive, was published less than 3 days ago. If it can't find a publish date, it fails. It also fails if a lockfile entry's address or checksum differs from the npm registry's, which stops a tampered lockfile.

We need our own check because nothing off the shelf covers this:

- `npm ci` installs whatever the lockfile says and ignores `min-release-age`. Tested on npm 12.2.3 on 2026-12-29: `npm install` refused a young package and `npm ci` accepted it.
- Dependabot's own cooldown skips security updates. Its maintainers have also said it doesn't cover transitive packages.

The script reads its number, and any `min-release-age-exclude` entries, from `.npmrc`. That makes `.npmrc` the one lever, and an exclude entry is the emergency override. A test checks that `dependabot.yml` uses the same number.

### 5.3 Vulnerabilities

| When | Check | On a finding |
|---|---|---|
| Every PR | Dependency review: does this PR **add** a known vulnerability? | Blocks the merge |
| Every PR | `npm audit signatures`: were packages signed by the registry? | Blocks the merge |
| Daily on `main` | `npm audit`, plus Syft and Grype | Opens or updates one issue |
| Continuous | Dependabot alerts | Dependabot opens a fix PR |

`npm audit` deliberately does not block PRs. Otherwise one new CVE with no fix would stop every other patch from merging.

### 5.4 The pipeline itself

- Every action is pinned to a full commit SHA, and the repository setting that requires this is on.
- Workflows get read-only tokens by default. Only the auto-merge and daily jobs get more.
- `pull_request_target` is not used, because it can hand write access to untrusted code.
- Action updates arrive as one grouped PR and **wait for Pat**. They change the code that enforces every other rule.

## 6. How a patch lands

1. An advisory is published. Dependabot opens a PR with the fix.
2. The required checks run: tests, secret scan, release age, dependency review and signatures.
3. A workflow turns on auto-merge if the author is Dependabot and the update is an npm patch or minor.
4. If the fix is under 3 days old, only the release-age check is red. That is expected.
5. A daily job re-runs failed release-age checks. Once the fix is old enough, the check goes green and GitHub merges it.
6. If any other check fails, or the update is a major, the repair agent takes over (phase 5).

**What still needs Pat**

| Case | Why it isn't automatic |
|---|---|
| Approving a repair or a major version | The agent may have changed application code or tests, so the tests alone no longer prove it is safe |
| Updates to GitHub Actions, one grouped PR | They change the code that enforces every other rule |
| A vulnerability with no fix that the agent can't work around | Someone has to accept the risk or drop the package |

**Branch rules on `main`:** changes need a PR, all checks above are required, force pushes are blocked, and code owners must approve. The general approval count is zero, so a PR that only touches the two npm files needs no approval. GitHub doesn't let authors approve their own PRs, and Claude opens PRs under Pat's account, so Pat merges those with a bypass that is limited to pull requests.

**Known limits**

- GitHub doesn't start push workflows for merges made with the built-in token. The daily job therefore also re-tests `main`.
- GitHub turns off scheduled workflows in public repos after 60 days without activity. The README must mention this.
- Dependabot can't fix a vulnerability that has no patched release. That becomes an issue, which the repair agent picks up first.
- Dependabot doesn't update the npm or scanner versions pinned in mise. The daily job reports when they fall behind.

## 7. Tests

Built-in `node:test`, with no test framework to patch.

- Tests start the real server on a free port and send real HTTP requests. No mocks of Fastify or its plugins.
- `npm test` fails below 90% line or branch coverage of `src/`.
- Every runtime dependency needs at least one test that fails if that dependency stops working. For example, assert that Helmet's headers are present.
- The release-age script has its own tests: old, new, unknown date, and excluded.
- Fake secrets used in tests are generated while the test runs, so push protection doesn't reject them.

## 8. Working with Claude

| Piece | When | Contents |
|---|---|---|
| `SPEC.md` | Phase 1 | This document |
| `CLAUDE.md` | Phase 1 | Under 40 lines: commands, decisions and gotchas that the code doesn't show |
| `.claude/settings.json` | Phase 1 | Deny rules for reading `.env` files and for `--no-verify`. Best effort only: CI is the real check |
| Skills | After doing a task twice | Likely first: triage a CVE that has no fix |

`CLAUDE.md` is advice that Claude can miss. Settings, hooks and required checks are enforcement. Anything that must always hold belongs in the second group.

Each pull request explains why the change was made that way, so the history doubles as Pat's notes.

## 9. Phases and definition of done

Each phase is one pull request, except where noted.

| Phase | Delivers | Done when |
|---|---|---|
| 1. Server and tests | App, tests, toolchain, CI test run, `CLAUDE.md`, README | A fresh clone reaches passing tests with the documented commands |
| 2. Secrets | Hook and CI scan | A fake token is blocked by the hook, and by CI after `--no-verify` |
| 3. Gates | Release age, dependency review, signatures, branch rules | A PR with a young package and a PR with a vulnerable package are both blocked |
| 4. Self-patching | Dependabot, auto-merge, daily job | The drill below passes |
| 5. Repair agent | A scheduled Claude task that picks up failed patches, majors and unfixable CVEs, and pushes a proposed repair | A planted breaking update gets a working repair PR with no prompting |
| 6. Features | The three feature PRs in section 3 | Each adds a dependency and a test that exercises it |
| 7. Docker (later) | Local image, scanned by Grype | Specified when we get there |

**The drill.** Dependabot only raises alerts for the default branch, so a test branch can't prove this. Pat merges an old, vulnerable version of a real dependency into `main` through a temporary rule bypass. The drill passes when Dependabot opens the fix, every check runs and the PR merges with nobody touching it. The server only listens locally, so the exposure is negligible.

**Repair agent cost.** Running Claude inside GitHub Actions needs an API key, which costs money and is a real credential. The plan is a scheduled task in Pat's Claude project instead, which uses the existing subscription. The rest of the pipeline must work without it.

**Result, 2026-12-29:** passed. Pat merged fastify 5.12.4 in [#6](https://github.com/pberard19/self_patching_server/pull/6). Dependabot opened [#7](https://github.com/pberard19/self_patching_server/pull/7) 80 seconds later, all checks ran, and it merged itself 28 seconds after that.

The drill also showed that:

- Dependabot ignores `min-release-age` for security updates, so the release-age check is the only thing holding back a young fix.
- Dependabot runs npm on Node 24. `devEngines.runtime` therefore warns instead of failing, because a failure broke Dependabot's own vulnerability audit.

## 10. Setup only Pat can do

Before phase 3, turn on Dependabot alerts and security updates, push protection, auto-merge, and required SHA pinning. Exact steps will come with that PR.

## Sources

- [Dependabot options: cooldown](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)
- [Dependabot cooldown and transitive packages](https://github.com/dependabot/dependabot-core/issues/14683)
- [Automating Dependabot with Actions](https://docs.github.com/en/code-security/tutorials/secure-your-dependencies/automate-dependabot-with-actions)
- [Dependency review action](https://github.com/actions/dependency-review-action)
- [SHA pinning policy](https://github.blog/changelog/2025-08-15-github-actions-policy-now-supports-blocking-and-sha-pinning-actions/)
- [Betterleaks](https://github.com/betterleaks/betterleaks)
