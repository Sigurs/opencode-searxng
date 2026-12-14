# Tasks

## 1. Confirm new dependencies

- [x] 1.1 Present the "Dependencies needing the user's confirmation" table in design.md to the user: `actions/checkout` v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`, no release in the last 3 months), `actions/setup-node` v7.2.0 (`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`), Node.js 26.15.0 with npm 11.21.3 (22 HIGH `tar` 7.5.22 CVEs, not applicable to `npm publish`), and `node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e` for the manual first publish. Re-check OSV for CVEs and any newer releases first. Verify: the user's explicit confirmation of each, or replacement versions, is recorded before any of them appears in a file.

  Recorded: on 2026-12-14 the user explicitly confirmed all four entries of the design.md table, unchanged. Re-checked the same day: each is still the latest release, both action tag SHAs verified, and OSV lists no advisories for either action.

## 2. Workflow

- [x] 2.1 Before writing the workflow, read `action.yml` of `actions/setup-node` at `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` to see whether a `package-manager-cache` input exists (design Decision 3). Verify: the answer is noted in the PR or commit description, and the workflow sets the input to `false` only if it exists.

  Recorded: the input exists at that SHA (default `true`), so the workflow sets `package-manager-cache: false`.
- [x] 2.2 Add `.github/workflows/publish.yml` as described in design Decisions 1–4:
  - triggered by `push` of tags `v*` only
  - top-level `permissions: contents: read`
  - a `check` job on `ubuntu-24.04`: checkout with `persist-credentials: false`, then the tag/version step that reads `$GITHUB_REF_NAME` from the environment, then `make install typecheck test scan`
  - a `publish` job with `needs: check` and `id-token: write`: checkout, `setup-node` with `node-version: 26.15.0`, `npm --version`, then `npm publish --access public --provenance --ignore-scripts`
  - every `uses:` pinned to the confirmed full SHA with a `# vX.Y.Z` comment

  Verify: the file parses as YAML (`python3 -c 'import yaml,sys; yaml.safe_load(open(sys.argv[1]))' .github/workflows/publish.yml` or an equivalent run in a container), `grep -E 'uses: [^@]+@[0-9a-f]{40} # v' .github/workflows/publish.yml` matches every `uses:` line, and the file contains no `${{` inside a `run:` script and no `secrets.`.
- [x] 2.3 Check the tag/version step locally with the same shell line: with `GITHUB_REF_NAME=v0.1.0` it exits 0, and with `GITHUB_REF_NAME=v9.9.9` it exits 1 and prints both values. Verify: both exit codes as stated.

## 3. Package metadata and docs

- [x] 3.1 Change `repository` in `package.json` to `{ "type": "git", "url": "git+https://github.com/Sigurs/opencode-searxng.git" }` (design Decision 5). Verify: `make install typecheck test` still passes and `bun.lock` is unchanged (`git diff --exit-code bun.lock`).
- [x] 3.2 Add a short "Releasing" section to `README.md`: bump `version` in `package.json`, commit, `git tag v<version>`, `git push origin v<version>`, plus one sentence that the workflow runs the checks and publishes with provenance. Verify: the section has at most 10 lines and its commands match the workflow's tag pattern and version check.
- [x] 3.3 Run the project's checks: `make install typecheck test scan`. Verify: all exit 0, or any new HIGH/CRITICAL finding is reported to the user with CVE, package, installed and fixed versions and a proposed mitigation.

## 4. One-time manual setup (done by the user; give exact commands, do not run them)

- [ ] 4.1 Tell the user how to create github.com/Sigurs/opencode-searxng as a SHA-256 repository: in the web UI, pick SHA-256 as the hash algorithm when creating it, or use the REST API (`gh repo create` has no option for it). Then the user runs `git remote add origin git@github.com:Sigurs/opencode-searxng.git` and `git push -u origin master`. Verify: the REST endpoint for a repository's hash algorithm reports SHA-256, and `git ls-remote origin master` prints a 64-character ID equal to the local `git rev-parse master`.
- [x] 4.2 Ask the user to confirm the first-publish route. Recommended: publish `0.1.0` by hand. The alternative is a placeholder `0.0.0` (design Decision 6). Verify: the answer is recorded, and the following tasks are adjusted if the user picks the alternative.

  Recorded: the user chose the recommended route, publishing `0.1.0` by hand. The following tasks need no change.
- [ ] 4.3 Give the user the commands for the manual first publish from commit `45b1160…`, which has no workflow file:
  - `git tag v0.1.0 45b1160` and `git push origin v0.1.0`
  - `git worktree add ../opencode-searxng-v0.1.0 v0.1.0`
  - in that worktree, publish from the confirmed `node` image: `podman run --rm -it --read-only --tmpfs /tmp -e HOME=/tmp --cap-drop=all --security-opt no-new-privileges --userns=keep-id --user "$(id -u):$(id -g)" -v "$PWD":/src:ro,Z -w /src docker.io/library/node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e sh -c 'npm login && npm publish --access public --ignore-scripts'` (npm requires 2FA for the login)

  Verify: `npm view @sigurs/opencode-searxng@0.1.0 version` prints `0.1.0`, and no workflow run appears for tag `v0.1.0`.
- [ ] 4.4 Give the user the trusted publisher settings for the time the next release is ready. They expire after 2 days without a successful publish. On npmjs.com, open package settings → Trusted publishing → GitHub Actions, and enter owner `Sigurs`, repository `opencode-searxng`, workflow `publish.yml`, no environment, and under "Allowed actions" tick `npm publish` (not `npm dist-tag`; `npm stage publish` is always allowed). Alternatively, with npm 11.15.0 or later, run `npm trust github --repo Sigurs/opencode-searxng --file publish.yml`. Verify: the user confirms the entry is listed on the package's settings page (or by `npm trust list`).

## 5. First CI release and risk verification

- [ ] 5.1 After the user bumps to `0.1.1`, commits and pushes tag `v0.1.1`, check the `check` job log. Verify: checkout succeeds on the SHA-256 repository, `git rev-parse HEAD` in the job is 64 characters, the rootless `podman` targets run, the tag/version step passes, and `make scan` exits 0. If podman fails, follow the fallback in design.md Risks and stop for the user's review.
- [ ] 5.2 Check the `publish` job and the result. Verify: the log shows npm 11.5.1 or later, no `NPM_TOKEN` is configured in the repository's secrets, `npm view @sigurs/opencode-searxng@0.1.1 --json` shows `dist.attestations` with a provenance predicate, the provenance names `github.com/Sigurs/opencode-searxng` and the 64-character tagged commit, and `npm audit signatures`, run in a throwaway container project that installs the package, reports a verified attestation. If npm or Sigstore rejects the 64-character SHA, stop and report it to the user (design.md Risks).
- [ ] 5.3 Optional, after 5.2 succeeds: suggest that the user sets "Require two-factor authentication and disallow tokens" in the package's publishing access settings on npmjs.com. Verify: the user confirms or declines.

## Workflow follow-up

- After review and apply, archive the change with spec sync, then commit at midnight UTC as the user's OpenSpec workflow requires.
