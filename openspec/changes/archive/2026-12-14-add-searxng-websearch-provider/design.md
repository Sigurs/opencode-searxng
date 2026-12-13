# Design

## Context

The repository is empty apart from the OpenSpec setup. Motivation and scope are in proposal.md; the behavior contract is in `specs/searxng-websearch/spec.md`.

The opencode v2 plugin contract below was checked against the published `@opencode/plugin@2.5.1` and `@opencode/schema@2.5.1` type definitions, not only against the docs:

- A plugin's default export is `{ id, setup(ctx) }`. `Plugin.define` returns its argument unchanged (`export function define(plugin) { return plugin; }`).
- `ctx.options` is `Readonly<Record<string, any>>`. It holds the `options` object from the user's `"plugins": [{ "package": "@sigurs/opencode-searxng", "options": {...} }]` entry.
- `ctx.websearch.transform((editor) => { ... })` is called with an editor that has:
  - `editor.add({ id, name, execute })`, where `execute(input: { query }, { signal }) => Promise<WebSearch.Result[]>`
  - `editor.default.get()` and `editor.default.set(id | false)`
- `WebSearch.Result` is `{ url: string; title?: string; content?: string; time: { published?: number } }`. The schema annotates `published` as "Publication time in milliseconds since the Unix epoch".
- The user picks a provider with `"websearch": { "provider": "<id>" }`. The id is a branded string, so custom ids are allowed. `"provider": "random"` or `"websearch": false` are also valid.
- The provider input carries only `query`. The model cannot pass categories, page number or time range through the built-in `websearch` tool.

SearXNG facts this design relies on:
- `GET /search?q=…&format=json` returns JSON with a `results` array. Each result has `url`, `title`, `content` and an optional `publishedDate`.
- An instance returns 403 when `json` is not in `search.formats`.
- The optional limiter, which needs Valkey, can block or throttle clients that look like bots. The client IP can be exempted with `pass_ip` in `limiter.toml`.

## Goals / Non-Goals

**Goals:**
- Plug into opencode's existing `websearch` tool, so permissions, the `/connect` and provider selection UX, and model prompting all stay opencode's.
- No runtime dependencies. The plugin should be one small module that a reader can audit in minutes.
- Fail at load time for configuration mistakes, and at search time with errors that say how to fix the instance.

**Non-Goals:**
- Exposing SearXNG-specific arguments (categories, page number, engines) to the model.
- Fetching page bodies. opencode's `webfetch` tool already does that.
- Retries or caching. opencode's `random` mode handles failover across providers.

## Decisions

### 1. Register a web search provider, not a custom tool
Use `ctx.websearch.transform` → `editor.add({ id: "searxng", name: "SearXNG", execute })`.
- **Why:**
  - Users already know the `websearch` tool and its `websearch` permission action.
  - Agents and prompts that call `websearch` work unchanged.
  - Switching providers is a one-line config change.
- **Alternative considered:** a separate `searxng_search` tool through `ctx.tool.transform`. It could take extra arguments such as categories and page number. But it would sit alongside the built-in tool rather than replace it, it would need its own `ctx.permission.assert` handling, and models would have to be told which of the two to use. It can be added later if the single `query` input turns out too limiting.

### 2. Do not touch the default provider selection
The plugin never calls `editor.default.set`. Users opt in with `"websearch": { "provider": "searxng" }`, and the README documents this.
- **Why:** a plugin silently taking over web search would surprise users, and it would override a choice they made elsewhere.
- **Alternative considered:** setting the default when `editor.default.get()` is `undefined`. It saves one config line, but it makes behavior depend on load order and on how the other config layers merge.

### 3. Zero runtime dependencies; opencode types are dev-only
- `src/index.ts` uses `import type { Plugin, PluginOptions, WebSearch } from "@opencode/plugin"`. It default-exports a plain `{ id, setup }` object, checked with `satisfies Plugin.Plugin`. (`satisfies` is TypeScript's compile-time check that a value matches a type without changing the value's type. It is roughly a static `isinstance` assertion.)
- `package.json`:
  - `"dependencies": {}`
  - `"devDependencies"`: `@opencode/plugin`, `typescript` and `@types/bun`, each pinned exactly
  - `"peerDependencies": { "@opencode/plugin": ">=2.4.0 <3" }` with `"peerDependenciesMeta": { "@opencode/plugin": { "optional": true } }`
- **Why:** `@opencode/plugin` pulls in `effect`, `@ai-sdk/provider`, `@opencode/client` and more. Since `define` is an identity function, importing it at runtime would add that whole tree for nothing. The optional peer dependency still records which opencode releases the plugin targets, which the docs ask published plugins to do, without installing a second copy.
- **Lower bound 2.4.0:** `@opencode/plugin@2.4.0` has the same web search provider interface. Typecheck and the full unit test suite pass against it, so the peer range is `>=2.4.0 <3`.
- **Alternative considered:** `"dependencies": { "@opencode/plugin": "latest" }`, as in the docs example. That is simpler to copy, but it is a heavy, unpinned install for an identity function.

### 4. Ship TypeScript source, no build step
`"exports": { ".": "./src/index.ts" }` and `"files": ["src"]`, matching the opencode plugin docs example. The code uses only erasable TypeScript syntax: no `enum`, `namespace` or parameter properties. That way it also runs under Node's type stripping.
- **Alternative considered:** compiling to `dist/*.js`. It adds a build step and a second file layout, and the opencode host does not need it.

### 5. Two small modules
- `src/searxng.ts` holds pure logic plus one `fetch` call:
  - `parseOptions(raw) → Options`, which throws on invalid input
  - `buildUrl(options, query) → URL`
  - `mapResults(json, limit) → WebSearch.Result[]`
  - `search(options, query, signal) → Promise<WebSearch.Result[]>`
- `src/index.ts` holds the plugin glue: `setup(ctx)` parses `ctx.options` and registers the provider with `ctx.websearch.transform`.
- **Why:** the mapping and validation can be unit-tested without an opencode host, and the glue stays small enough to check by reading it.

### 6. Option handling
- `url` is parsed with `new URL()` and must use the `http:` or `https:` protocol.
- The search endpoint is built as `new URL("search", base)`, where `base` always ends in `/`. This keeps sub-paths such as `/searx` as the spec requires.
- `limit` and `timeout` must pass `Number.isInteger(v) && v > 0`.
- `params` must be a plain object with string, number or boolean values. Each value is set with `searchParams.set(key, String(value))` before `q` and `format`, so those two always win.
- Validation runs in `setup`, so mistakes show up when the plugin loads rather than on the first search.
- **Why `params` instead of separate `language`, `safesearch` and similar options:** SearXNG has many request parameters and instance-specific engines. One passthrough object covers them all, with no plugin code to keep in sync with SearXNG.

### 7. Timeout and cancellation
The request uses `AbortSignal.any([context.signal, AbortSignal.timeout(timeout)])`. When `fetch` rejects, the plugin checks why:
- If the timeout signal fired (its reason is a `TimeoutError`), it reports "timed out after N ms".
- If opencode's signal fired, it rethrows the abort reason unchanged.

All three APIs (`fetch`, `AbortSignal.any` and `AbortSignal.timeout`) are built into Bun and into Node ≥ 20.3.

### 8. Request headers
The plugin sends `Accept: application/json` and `User-Agent: opencode-searxng`. It adds `Accept-Language` only when `params.language` is set.
- **Why:** the instance can then identify the client in its logs. The plugin does not try to look like a browser to get past the limiter's bot detection. The supported fix is `pass_ip`, which the README and the 429 error message both point to.

### 9. Result mapping
- Results whose `url` is not a non-empty string are dropped.
- `title` and `content` are kept only if they are non-empty strings.
- `publishedDate` is parsed with `Date.parse`. It is kept only if the result is finite.
- Output keeps SearXNG's order and is cut to `limit`.
- SearXNG's `answers`, `infoboxes` and `suggestions` are ignored, because `WebSearch.Result` has no place for them.

### 10. Tooling runs in a container on Bun
- A `Containerfile` is based on the official `oven/bun` slim image, pinned by digest. The base image is to be confirmed with the user before it is added.
- The container runs as a non-root user and works with any UID. It mounts only the project and gets no credentials.
- `Makefile` targets wrap `podman run`:
  - `install`: `bun install --frozen-lockfile`
  - `typecheck`: `bunx tsc --noEmit`
  - `test`: `bun test`
  - `integration`: starts a pinned `searxng/searxng` container with a test `settings.yml` (JSON enabled, limiter off) and runs `bun test test/integration`
  - `scan`: `trivy fs .`
- **Why Bun:** opencode and `@opencode/plugin` themselves use Bun (the package's own scripts run `bun test`). Bun runs TypeScript directly and has a built-in test runner and HTTP server, so tests need no extra libraries.
- **Alternative considered:** Node with `node:test` and type stripping. It would work too, but needs `@types/node` and a separate HTTP stub setup.

### 11. Tests use a real local HTTP stub, not a mocked `fetch`
Unit tests start `Bun.serve({ port: 0 })` returning canned SearXNG responses, such as a normal page, a 403, a 429, an HTML page, or a slow response. They then call `search()` and `setup()` against a fake `ctx`. The fake records what is passed to `ctx.websearch.transform`. That exercises URL building, headers, abort handling and the error paths over real HTTP. The integration test, which only runs from `make integration`, checks the same provider against a real SearXNG container.

## Risks / Trade-offs

- **[Risk] The v2 plugin API changes in a minor release.** One source reports breaking SDK changes in 2.1 and 2.2. → Mitigations:
  - the peer range `>=2.4.0 <3`
  - the dev dependency pinned to the exact version tested
  - typecheck against that version
  - a release note to re-test on each opencode minor release
- **[Risk] Built-in `websearch` input is only `query`.** Agents cannot narrow results by category or time range. → Mitigations: the `params` option sets instance-wide defaults, and SearXNG bang syntax (`!gh foo`) and `site:` work inside the query itself. A dedicated tool remains possible later (Decision 1).
- **[Risk] The limiter blocks the plugin.** Instances with `server.limiter: true` may flag a non-browser client. → Mitigation: a clear 429 error and README steps for `pass_ip`. The integration test covers the limiter-off setup.
- **[Risk] opencode's loader cannot load `.ts` from an installed npm package on some host runtime.** → Mitigation: the docs example ships `.ts` this way. Task 6.3 checks it by installing the packed tarball in a real opencode 2.4+ instance. If that fails, the fallback is a `tsc` emit to `dist/`.
- **[Trade-off] Fail-at-load validation.** A bad option disables the plugin entirely instead of failing only at search time. This is intended, because it surfaces typos immediately.

## Migration Plan

This is a new package, so there is nothing to migrate.

**Release:**
1. Publish `@sigurs/opencode-searxng@0.1.0` to npm (`npm publish --access public`; scoped packages default to private) from github.com/sigurs/opencode-searxng.
2. Users add `{ "package": "@sigurs/opencode-searxng", "options": { "url": "…" } }` to `"plugins"` and set `"websearch": { "provider": "searxng" }`.

**Rollback:** remove the plugin entry, or switch `websearch.provider` back.

## Open Questions

- Does `"provider": "random"` include plugin-registered providers in its rotation? This only affects a README note, not behavior. Check during the manual end-to-end test (task 6.3).
- License for the package. MIT is assumed, matching opencode and `@opencode/plugin`. Confirm before publishing.
