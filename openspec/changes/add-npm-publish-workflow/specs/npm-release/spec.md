# Spec Delta

## Purpose

Defines how a version of `@sigurs/opencode-searxng` gets published to npm: only from a version tag, only after the project's checks pass, and only through short-lived OIDC credentials with provenance.

## ADDED Requirements

### Requirement: Release is triggered by a version tag
The repository SHALL publish the package to npm only when a tag matching `v*` is pushed. Pushes of branches and pull requests SHALL NOT publish.

#### Scenario: Version tag pushed
- **WHEN** a tag `v0.1.1` is pushed to github.com/Sigurs/opencode-searxng
- **THEN** the release workflow starts for the tagged commit

#### Scenario: Branch push does not release
- **WHEN** a commit is pushed to a branch without a tag
- **THEN** no release workflow runs and nothing is published

### Requirement: Tag must match the package version
The release SHALL fail before any check or publish step when the tag name is not `v` followed by the `version` field of `package.json` at the tagged commit.

#### Scenario: Tag and version match
- **GIVEN** `package.json` has `"version": "0.1.1"`
- **WHEN** tag `v0.1.1` is pushed
- **THEN** the release proceeds to the checks

#### Scenario: Tag and version differ
- **GIVEN** `package.json` has `"version": "0.1.0"`
- **WHEN** tag `v0.1.1` is pushed
- **THEN** the release fails, the log shows both values, and nothing is published

### Requirement: Checks gate the publish
The release SHALL install dependencies from the lockfile with install scripts disabled, typecheck, run the unit tests and run a Trivy scan for HIGH and CRITICAL findings that honours `.trivyignore`. The package SHALL be published only if all of these pass.

#### Scenario: All checks pass
- **WHEN** install, typecheck, unit tests and the Trivy scan all succeed
- **THEN** the publish step runs

#### Scenario: A check fails
- **WHEN** any of install, typecheck, unit tests or the Trivy scan fails, including a HIGH or CRITICAL finding not listed in `.trivyignore`
- **THEN** the release fails and nothing is published

### Requirement: Publish without stored npm credentials
The release SHALL authenticate to npm with npm trusted publishing (a short-lived GitHub OIDC token). The repository SHALL NOT store an npm access token as a secret or in any file.

#### Scenario: Publish through trusted publishing
- **GIVEN** a trusted publisher on npmjs.com for repository `Sigurs/opencode-searxng` and workflow file `publish.yml`
- **WHEN** the checks pass for tag `v0.1.1`
- **THEN** version `0.1.1` is published as a public package without any npm token configured in the repository

#### Scenario: Publish from an unregistered workflow is refused
- **WHEN** a publish is attempted from a workflow or repository that is not registered as the trusted publisher
- **THEN** npm rejects it and nothing is published

### Requirement: Published versions carry provenance
Each version published by the release SHALL carry an npm provenance attestation that links it to the source repository, the tagged commit and the release workflow.

#### Scenario: Provenance is visible
- **WHEN** a version has been published by the release
- **THEN** its npm registry metadata includes a provenance attestation naming github.com/Sigurs/opencode-searxng and the tagged commit

### Requirement: Release runs with least privilege
The release SHALL grant the workflow read-only repository access by default and SHALL grant OIDC token issuance only to the publish step's job. Every third-party action SHALL be referenced by full commit SHA.

#### Scenario: Check job cannot mint OIDC tokens
- **WHEN** the check job runs
- **THEN** it has only read access to repository contents and no `id-token` permission

#### Scenario: Actions are immutable references
- **WHEN** the workflow file is inspected
- **THEN** every `uses:` reference is a full commit SHA, not a tag or branch
