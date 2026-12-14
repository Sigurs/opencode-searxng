# Design

## Context

- Motivation and scope: proposal.md. Required behavior: `specs/npm-release/spec.md`.
- The package ships TypeScript source and has no build step (archived change `2026-12-14-add-searxng-websearch-provider`, design decision 4: `exports` is `./src/index.ts`, `files` is `["src"]`). The release therefore checks and publishes; it builds nothing.
- Local checks already exist as Makefile targets that run in containers through `podman`:
  - `install`: `bun install --frozen-lockfile --ignore-scripts`
  - `typecheck`: `bunx tsc --noEmit`
  - `test`: `bun test`
  - `scan`: Trivy `fs` with `.trivyignore`, then Trivy `image` on the dev image, both `--severity HIGH,CRITICAL --exit-code 1`

  The dev image is `oven/bun:1.4.5-alpine` and Trivy is `0.77.0`, both pinned by digest. `make integration` needs a SearXNG container and stays local.
- The repository uses the SHA-256 object format, so commit IDs are 64 hex characters. It will be hosted at github.com/Sigurs/opencode-searxng. GitHub has offered SHA-256 repositories as a public preview since 2026-12-03. The format is chosen when the repository is created and cannot be changed afterwards [1].
- `package.json` is at version `0.1.0`, has never been published, and sets `"repository": "github:sigurs/opencode-searxng"`.

## Goals / Non-Goals

**Goals:**
- One workflow file, triggered by a version tag, that runs the same checks as local development and then publishes with OIDC and provenance.
- No long-lived npm credential anywhere: not in GitHub secrets, not in the repository.
- Every new external piece (action, runtime) pinned and listed for the user's confirmation.

**Non-Goals:**
- CI on push or pull request. This is a single-maintainer repository and `make` runs the same checks locally. A tag-only workflow keeps the change minimal, and the `check` job still gates every publish. It can be added later as a separate change.
- Running `make integration` in CI.
- GitHub Releases, changelogs or automated version bumps.
- A protected GitHub deployment environment with manual approval (see Open Questions).

## Decisions

### 1. Trigger on `v*` tags only, and check the tag against `package.json` first
`on: push: tags: ["v*"]`. The first step of the `check` job compares `$GITHUB_REF_NAME` with `v` + `jq -r .version package.json` (`jq` is preinstalled on GitHub's Ubuntu runners). On a mismatch it prints both values and exits 1.
- The tag name is read from the environment variable `GITHUB_REF_NAME`, never interpolated into the script with `${{ }}`. That keeps a crafted tag name from injecting shell code (OWASP A03, Injection).
- **Alternative considered:** derive the version from the tag and write it into `package.json` in CI. That makes the committed `package.json` disagree with the published one, so it was rejected.

### 2. The `check` job runs the existing Makefile targets with `podman`, not as a `container:` job
`runs-on: ubuntu-24.04`, then `make install typecheck test scan`. GitHub's Ubuntu 24.04 image ships Podman 4.9.3, GNU Make 4.3 and Git 2.56.1 [5].
- **Why:** this is exactly what runs locally: the same pinned bun and Trivy images, the same sandbox flags (non-root with the runner's UID, read-only root filesystem, no capabilities, no network for typecheck and test, project mounted read-only except during install). There is one definition of "the checks", in the Makefile.
- **Why not `container: oven/bun:1.4.5-alpine@sha256:…`** (the requested first choice): it is impractical here, for three reasons.
  1. GitHub runs job containers as root unless `options: --user` is set, and a non-root user then fights the runner over file ownership in the mounted workspace and `_temp` directories. Running as root breaks the project's non-root rule.
  2. JavaScript actions such as `actions/checkout` run inside the job container with a Node build the runner injects. On a musl-based Alpine image that is a known source of failures [9].
  3. Trivy is a different image, so the scan would need a second job or a nested container anyway, and the job container has no container runtime.
- **Scan scope:** `make scan` runs `trivy fs` and also `trivy image` on the dev image that `make` builds. The user's rule is that build scripts scan every image they build, so the image scan stays. The cost: a new HIGH Alpine CVE in the dev image blocks a release until it is fixed or accepted in `.trivyignore`. That is the same behavior as running `make scan` locally.
- No dependency between the jobs passes files. `node_modules` from `make install` stays in the `check` job.

### 3. The `publish` job uses npm trusted publishing on a pinned Node.js
```yaml
publish:
  needs: check
  runs-on: ubuntu-24.04
  permissions:
    contents: read
    id-token: write
  steps:
    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      with:
        persist-credentials: false
    - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
      with:
        node-version: 26.15.0
    - run: npm --version
    - run: npm publish --access public --provenance --ignore-scripts
```
- **npm version:** trusted publishing needs npm CLI 11.5.1 or later and Node 22.14.0 or later [2]. Node 26.15.0 (current LTS "Lithium", a security release from 2026-12-07) bundles npm 11.21.3 [6], so the job needs no `npm install -g npm`. The `npm --version` step records the version in the log.
- **Why Node 26.15.0:** it is the latest LTS release. Node 24.24.0, the maintenance LTS, bundles the same npm 11.21.3 and would work too.
- **No `registry-url`:** npm's default registry is already `registry.npmjs.org`. Without `registry-url`, `setup-node` writes no `.npmrc` with a `NODE_AUTH_TOKEN` placeholder, so npm has nothing to try before the OIDC exchange.
- **No cache:** the job installs nothing, so `setup-node` gets no `cache` input. If `setup-node@v7.2.0` still has the `package-manager-cache` input, set it to `false`, because a cache restored into a job that holds `id-token: write` is a cache-poisoning path (setup-node v7.0.0 docs [7]).
- **`--provenance`:** with trusted publishing it is on by default [2][3]. The flag stays anyway to document the intent, and so that a run without OIDC fails instead of publishing silently without provenance.
- **`--ignore-scripts`:** the package has no lifecycle scripts. The flag makes sure none is added unnoticed and then runs while the job holds the OIDC permission.
- **`--access public`:** scoped packages are private by default.
- **Alternative considered:** a long-lived `NPM_TOKEN` secret. Rejected by the spec. Trusted publishing tokens are short-lived and bound to this repository and workflow file.
- **Alternative considered:** run `npm publish` in a pinned `node` container through `docker run`. npm's OIDC and provenance code reads many `ACTIONS_*`, `GITHUB_*` and `RUNNER_*` variables that would have to be passed through by hand, and npm only supports GitHub-hosted runners [2]. `setup-node` is the documented path.

### 4. Least privilege
- Top-level `permissions: contents: read`. The `check` job inherits only that. Only the `publish` job adds `id-token: write`.
- Both checkouts set `persist-credentials: false`, so the `GITHUB_TOKEN` is not left in `.git/config`.
- Every `uses:` is a full commit SHA with a `# vX.Y.Z` comment. Tags are mutable: in March 2026 an attacker force-pushed 76 of 77 `aquasecurity/trivy-action` tags to credential-stealing code [8]. This design also avoids `trivy-action` entirely, because Trivy runs from the digest-pinned image in the Makefile.
- `runs-on: ubuntu-24.04`, not `ubuntu-latest`, so a runner image switch doesn't change the toolchain unannounced.

### 5. `repository` in `package.json` uses the explicit URL form
Change `"repository": "github:sigurs/opencode-searxng"` to `{ "type": "git", "url": "git+https://github.com/Sigurs/opencode-searxng.git" }`. Trusted publishing requires `repository.url` to "exactly match" the GitHub repository [2], and provenance verification compares it with the repository in the signing certificate [3].
- npm probably normalizes the shorthand to the same URL. But a mismatch only shows up as a rejected publish, so the explicit form removes that doubt for one changed line.
- The owner must be spelled `Sigurs`, as GitHub reports it. The match is case-sensitive: the first CI publish of `0.1.1` was rejected with E422 because `repository.url` said `sigurs` and the provenance said `https://github.com/Sigurs/opencode-searxng`. Nothing was published.

### 6. The first version is published by hand
Trusted publishing cannot create a package. The trusted publisher is configured in the settings of a package that already exists, and `npm trust` states "The package you're configuring must already exist on the npm registry" [4]. npm's staged publishing can create packages from automation, but only with a local session or a granular access token, and the first version then waits for a maintainer to promote it [10]. Either way, the first version needs a human with npm credentials.

Recommended bootstrap:
1. Tag `v0.1.0` on the current commit `45b1160…`, which has no `publish.yml`, so pushing that tag starts no workflow. Publish `0.1.0` by hand from that commit in a pinned `node` container (task 4.3). This version has no provenance.
2. Configure the trusted publisher only when the next release is ready: a new configuration that has no successful publish within 2 days expires and has to be recreated [2].
3. Every later version (`0.1.1` onward) is published by the workflow, with provenance.

- **Alternative considered:** publish a placeholder `0.0.0` by hand, then let CI publish `0.1.0` with provenance. That gives provenance on the first real version, but it leaves a junk version on the registry. It remains open to the user.

### 7. README gets a short "Releasing" section
Three steps (bump `version`, commit, push a `v` tag), plus one sentence that the workflow checks and publishes with provenance. The one-time setup lives in the tasks, not the README: it happens once and is about the maintainer's accounts.

## Dependencies needing the user's confirmation

None of these is added until the user confirms. CVE data comes from OSV.dev and a Trivy 0.77.0 scan, both run on 2026-12-14.

| Dependency | Version | Pin | Released | CVEs | Note |
|---|---|---|---|---|---|
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` | 2026-07-20 | none in OSV | **No release in the last 3 months.** Maintained by GitHub. Includes the SHA-256 checkout fix from v6.0.3 [11]. Not an immutable release. |
| `actions/setup-node` | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | 2026-12-02 | none in OSV | Immutable release. |
| Node.js (via setup-node) | 26.15.0 | exact version | 2026-12-07 | no open advisories (latest security release) | Bundles npm 11.21.3 (2026-11-18), which bundles `tar` 7.5.22 with 22 HIGH CVEs (fixed in `tar` 8.0.x; no CRITICAL). Same `tar` family already accepted in `.trivyignore`. They concern reading untrusted archives. The publish job only packs its own `src/`, so they don't apply. npm 12.2.3 bundles the same `tar`, so upgrading npm doesn't help. |
| `node` image, manual first publish only | `26.15.0-alpine` | `sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e` | 2026-12-09 | 0 CRITICAL; the same 22 HIGH `tar` 7.5.22 findings in npm | Run once by the user. Same reasoning as above. |
| GitHub runner | `ubuntu-24.04` (image 20261129.29.1) | label only | weekly | n/a | GitHub-hosted runners can't be pinned by digest, and npm trusted publishing requires them [2]. |

Already confirmed and reused unchanged through the Makefile: `oven/bun:1.4.5-alpine@sha256:da81…` (2026-11-19) and `aquasec/trivy:0.77.0@sha256:6c90…` (2026-12-01).

## Risks / Trade-offs

- **[Risk] `actions/checkout` or the runner's git fails on a SHA-256 repository.** → checkout fixed SHA-256 init in v6.0.3 [11], and v7.0.1 contains that fix. Git 2.56.1 on the runner is far above the 2.30 minimum [1]. The GitHub changelog doesn't mention Actions at all, though. Verification: task 5.1 checks the first run's checkout log and `git rev-parse HEAD` (64 characters).
- **[Risk] npm provenance or Sigstore rejects a 64-character commit SHA.** The in-toto DigestSet explicitly allows a 64-character `gitCommit` [12]. No npm or Fulcio documentation confirms SHA-256 git end to end, so this is unverified. → Verification: task 5.2 inspects the provenance of the first CI-published version. If the publish is rejected for this reason, nothing is published, and the version number is not used up. The spec requires provenance, so the fallback is not a token: stop, report it upstream, and revise this change with the user.
- **[Risk] Rootless `podman` with `--userns=keep-id` behaves differently on the GitHub runner** (for example AppArmor rules on user namespaces in Ubuntu 24.04). → Verification: task 5.1. If it fails, nothing is published. Fall back to `docker run` with the same flags in a Makefile variable, as a revision of this change.
- **[Risk] A failed `check` on a real tag.** Nothing is published. Fix it, bump to the next patch version and tag again. Moving an existing tag also works, but it needs a force push, which the user does.
- **[Risk] Anyone with write access can push a `v*` tag and publish.** That is acceptable for a single-maintainer repository. → A tag ruleset or a protected environment can restrict it later (Open Questions).
- **[Trade-off] Manual one-time setup.** The GitHub repository (SHA-256, public preview, choice is permanent), the first publish and the trusted publisher can't be automated without a long-lived token. Tasks list them step by step.
- **[Trade-off] Dev-image CVEs can block a release** (Decision 2). Accepted, to match local behavior and the scan-every-built-image rule.

## Migration Plan

1. The user creates the GitHub repository as SHA-256, adds it as `origin` and pushes `master`. Create it in the web UI or through the REST API: `gh repo create` has no SHA-256 option [1][13].
2. Tag `v0.1.0` on `45b1160…` and publish `0.1.0` by hand (Decision 6).
3. Apply this change, commit and push. No tag means no workflow run.
4. When `0.1.1` is ready, configure the trusted publisher (repository `Sigurs/opencode-searxng`, workflow `publish.yml`, no environment), bump the version, tag `v0.1.1` and push the tag.
5. Optional hardening once the CI publish works: in the package settings on npmjs.com, require 2FA and disallow tokens, so only the trusted publisher can publish [2].

**Rollback:** delete `.github/workflows/publish.yml` and remove the trusted publisher on npmjs.com. Published versions stay; deprecate them with `npm deprecate` if needed.

## Open Questions

- Should the `publish` job use a GitHub environment (for example `npm`) with a required reviewer? This adds a manual approval per release and the environment name to the trusted publisher entry. Not adopted, to keep it minimal. It can be added later without changing the specs.

## Sources

1. GitHub changelog, "SHA-256 Git repositories are now in public preview", 2026-12-03: https://blog.github.com/changelog/2026-12-03-sha-256-git-repositories-are-now-in-public-preview/
2. npm docs, "Trusted publishing for npm packages": https://docs.npmjs.com/trusted-publishers
3. npm docs, "Generating provenance statements": https://docs.npmjs.com/generating-provenance-statements
4. npm docs, `npm trust` (v11): https://docs.npmjs.com/cli/v11/commands/npm-trust
5. GitHub runner images, Ubuntu 24.04 readme (image 20261129.29.1): https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md
6. Node.js release index (Node and bundled npm versions): https://nodejs.org/dist/index.json
7. actions/setup-node releases (v7.0.0 Trusted Publisher and cache-poisoning docs, v7.2.0): https://github.com/actions/setup-node/releases
8. Aqua Security, "Trivy supply chain attack": https://www.aquasec.com/blog/trivy-supply-chain-attack/ and GHSA-69fq-xp46-6x23: https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23
9. Discussion of JavaScript actions failing in Alpine job containers (musl vs the injected Node): https://lightrun.com/answers/actions-checkout-error-etcrelease-no-such-file-or-directory
10. GitHub changelog, "npm staged publishing now supports creating new packages", 2026-10-02: https://blog.github.com/changelog/2026-10-02-npm-staged-publishing-now-supports-creating-new-packages/
11. actions/checkout releases (v6.0.3: "Fix checkout init for SHA-256 repositories"; v7.0.1): https://github.com/actions/checkout/releases
12. in-toto attestation spec, DigestSet (`gitCommit` is SHA-1 or SHA-256 hex): https://github.com/in-toto/attestation/blob/main/spec/v1/digest_set.md
13. Mergify, "SHA-256 Repositories on GitHub: What They Fix and What They Break": https://mergify.com/blog/github-sha-256-repositories
