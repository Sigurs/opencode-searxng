# Tasks

## 1. Project scaffolding and dev container

- [x] 1.1 Confirm with the user the `oven/bun` slim image tag and digest for the dev container and the `searxng/searxng` image tag and digest for integration tests. Then add a `Containerfile`: non-root, works with a random UID, project mounted, no credentials. Verify: `podman build` succeeds, and `podman run --user 12345:0 <image> bun --version` prints a version.
- [x] 1.2 Add `package.json`:
  - name `@sigurs/opencode-searxng`, version `0.1.0`, `"type": "module"`
  - `exports` `{ ".": "./src/index.ts" }`, `files` `["src"]`
  - `repository` `github:sigurs/opencode-searxng`, license MIT (confirm with the user)
  - empty `dependencies`
  - optional peer dependency `@opencode/plugin` `>=2.4.0 <3`
  - exact-pinned dev dependencies `@opencode/plugin`, `typescript` and `@types/bun`

  Before adding them, report each dev dependency's version, its CVE status (no CRITICAL; list HIGH) and its last release date to the user and get confirmation. Verify: `bun install` in the container writes `bun.lock` and `dependencies` stays empty.
- [x] 1.3 Add `tsconfig.json` (strict, `noEmit`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, Bun types), `.gitignore` (`node_modules/`) and `LICENSE`. Verify: `bunx tsc --noEmit` in the container exits 0 on an empty `src/index.ts`.
- [x] 1.4 Add `Makefile` targets `install` (`bun install --frozen-lockfile`), `typecheck`, `test` and `scan` (`trivy fs .` via the `trivy` skill's pinned container), all run in containers. Verify: each target exits 0, and `make scan` reports no CRITICAL/HIGH findings, or any found are reported to the user with a proposed mitigation.

## 2. Options and request URL (`src/searxng.ts`)

- [x] 2.1 Implement `parseOptions(raw)`:
  - `url` is required and must use the `http`/`https` protocol, normalized to a base ending in `/`
  - `limit` defaults to 10 and `timeout` to 10000; each must be a positive integer
  - `params` must be a plain object of string, number or boolean values
  - errors name the option and the bad value

  Verify: `bun test test/options.test.ts` covers every Instance URL configuration, Numeric options and Invalid params option scenario in the spec.
- [x] 2.2 Implement `buildUrl(options, query)`: `<base>search`, with `params` first, then `q` and `format=json` overriding. Verify: unit tests cover the "Query and format are sent", "Extra parameters are passed through", "Reserved parameters cannot be overridden" and "Instance under a sub-path" scenarios, both with and without a trailing slash.

## 3. Search and result mapping (`src/searxng.ts`)

- [x] 3.1 Implement `mapResults(json, limit)`:
  - drop results without a `url`
  - keep non-empty `title` and `content`
  - set `time.published` from `Date.parse(publishedDate)` when the result is finite
  - keep SearXNG's order and cut to `limit`
  - throw "not a SearXNG JSON result" when `results` is not an array

  Verify: `bun test test/mapping.test.ts` covers every Result mapping scenario.
- [x] 3.2 Implement `search(options, query, signal)` with `fetch`, `AbortSignal.any([signal, AbortSignal.timeout(timeout)])` and the headers `Accept: application/json` and `User-Agent: opencode-searxng`, plus `Accept-Language` when `params.language` is set. Verify: `bun test test/search.test.ts` runs against a `Bun.serve({ port: 0 })` stub, asserts the request path, query and headers, and gets mapped results back.
- [x] 3.3 Add error handling:
  - a 403 message about `search.formats`
  - a 429 message about the limiter and `pass_ip`
  - other statuses include the code
  - a non-JSON body is reported as such
  - network failures name the URL and the cause
  - a timeout reports "timed out after N ms"
  - cancellation by opencode rethrows the abort reason

  Verify: stub-server tests cover every Error reporting and Timeout and cancellation scenario, and the timeout test uses a short `timeout`, such as 50 ms, against a stub that never responds.

## 4. Plugin entry (`src/index.ts`)

- [x] 4.1 Default-export `{ id: "searxng", setup }`, checked with `satisfies Plugin.Plugin` and using type-only imports. `setup` parses `ctx.options` and calls `ctx.websearch.transform(editor => editor.add({ id: "searxng", name: "SearXNG", execute: (input, { signal }) => search(options, input.query, signal) }))`. It returns the registration's `dispose` as cleanup. Verify: `bun test test/plugin.test.ts` uses a fake `ctx` to check that the provider is registered with the right id and name, that `editor.default.set` is never called, that `execute` returns mapped results from the stub server, and that `setup` throws on invalid options.
- [x] 4.2 Verify that the package has no runtime imports. `grep -E '^import [^t]' src/*.ts` must match only relative imports, and `make typecheck` must pass.

## 5. Documentation

- [x] 5.1 Write `README.md`:
  - what the plugin does
  - SearXNG setup: `search.formats: [html, json]`, plus limiter notes with a `pass_ip` example
  - opencode config: the `plugins` entry with options, and `"websearch": { "provider": "searxng" }`
  - an options table: `url`, `limit`, `timeout`, `params`
  - `params` examples: `language`, `categories`, `engines`, `safesearch`, `time_range`
  - a troubleshooting section matching each error message
  - the supported opencode versions (`>=2.4.0 <3`)

  Verify: every option name and error message in the README matches the code (grep each one), and the config snippet parses as JSONC.

## 6. Integration checks

- [x] 6.1 Add `test/integration/settings.yml` (JSON enabled, limiter off), a `make integration` target that starts the pinned SearXNG container on a private network and runs `bun test test/integration`, and an integration test that runs one real query and asserts at least one result with an `http(s)` `url`. Verify: `make integration` passes, and the container is removed afterwards.
- [x] 6.2 Run `make install typecheck test scan` from a clean checkout. Verify: all targets exit 0, with no CRITICAL/HIGH Trivy findings left unaddressed.
- [x] 6.3 Manual end-to-end with the user:
  1. `npm pack`, install the tarball into an opencode 2.4.x or newer setup (the user has 2.4.6) with `url` pointing at a SearXNG instance, and set `"websearch": { "provider": "searxng" }`.
  2. Ask the agent to search.

  Verify: the `websearch` tool output cites SearXNG result URLs, and a wrong `url` produces the documented error. Record whether `"provider": "random"` includes `searxng`, and update the README to match.

  Result (2026-12-14, opencode 2.4.6): the search returned SearXNG result URLs, and a wrong `url` produced the documented `request failed` error. The user skipped the `random` check, so the README makes no claim about it.
- [x] 6.4 Run `openspec validate add-searxng-websearch-provider --strict`. Verify: it exits 0.

## Workflow follow-up

- Suggest a commit message to the user. Do not commit unless asked.
- Publishing to npm and creating the GitHub repo (github.com/sigurs/opencode-searxng) are left to the user.
- Archive the change after review.
