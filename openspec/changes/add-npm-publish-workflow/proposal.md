# Proposal

## Why

`@sigurs/opencode-searxng` is ready to ship (its packed tarball was checked end to end in opencode 2.4.6), but there is no release process. Publishing by hand from a laptop needs a long-lived npm token or an interactive login, gives users no provenance, and can skip the checks. A tag-triggered GitHub Actions workflow with npm trusted publishing (OIDC) publishes only checked commits, with provenance, and with no npm secret stored anywhere.

## What Changes

- Add `.github/workflows/publish.yml`, triggered only by pushing a tag that matches `v*`:
  - a `check` job: fails unless the tag equals `v` + `version` from `package.json`, then runs the existing Makefile targets `install`, `typecheck`, `test` and `scan` (Trivy `fs` and dev image, HIGH/CRITICAL, honouring `.trivyignore`) in the same pinned containers as local development
  - a `publish` job that needs `check`: `npm publish --access public --provenance` through npm trusted publishing (GitHub OIDC, `id-token: write`), with no `NPM_TOKEN` secret
  - least-privilege `permissions` (default `contents: read`), every action pinned by full commit SHA
- Change `repository` in `package.json` from the `github:` shorthand to the explicit URL form, because trusted publishing and provenance require it to match the GitHub repository exactly.
- Add a short "Releasing" section to `README.md`.
- Document the one-time manual setup: create the GitHub repository with the SHA-256 object format, publish the first version by hand (trusted publishing cannot create a package), then configure the trusted publisher on npmjs.com.
- New CI dependencies, pending the user's confirmation: `actions/checkout`, `actions/setup-node` and Node.js for the publish job. No CI trigger on push or pull request is added.

## Capabilities

### New Capabilities
- `npm-release`: how a version of the package gets onto npm: tag-triggered, gated on the project's checks and a tag/version match, published with OIDC and provenance, and no stored npm credentials.

### Modified Capabilities
<!-- None: the plugin's runtime behavior (searxng-websearch) does not change. -->

## Impact

- **New files:** `.github/workflows/publish.yml`.
- **Changed files:** `package.json` (`repository` field only), `README.md` (Releasing section).
- **Dependencies:** no change to the package's runtime or dev dependencies. CI adds two GitHub Actions and a pinned Node.js version, listed with versions, SHAs and CVE notes in design.md. They need the user's confirmation before they are added.
- **External systems:** a GitHub repository at github.com/sigurs/opencode-searxng (SHA-256, public preview) and a trusted publisher entry on npmjs.com. Both are set up once by the user.
- **Out of scope:** CI on push or pull request, the integration test in CI, building or bundling, changelog or GitHub Release generation.
