# Proposal

## Why

opencode 2.x ships a built-in `websearch` tool, but every built-in provider is a paid hosted API: Exa, Firecrawl, Parallel, Tavily or TinyFish. People who run their own SearXNG metasearch instance have no way to point that tool at it. The v2 plugin API now lets a plugin register its own web search provider (`ctx.websearch.transform`), so we can fill this gap with a small plugin and no API keys.

## What Changes

- New npm package `@sigurs/opencode-searxng` (source: github.com/sigurs/opencode-searxng). It is an opencode v2 server plugin with id `searxng`.
- On load, the plugin registers a web search provider with id `searxng` and name `SearXNG` with opencode's built-in `websearch` tool. Users select it with `"websearch": { "provider": "searxng" }`.
- The provider queries the configured SearXNG instance's JSON API (`/search?format=json`). It maps each result to opencode's `WebSearch.Result` fields: `url`, `title`, `content` and `time.published`.
- Configuration comes from plugin options in `opencode.jsonc`:
  - `url`: required.
  - `limit`: default 10.
  - `timeout`: in milliseconds, default 10000.
  - `params`: passed through to SearXNG, for example `language`, `categories`, `engines`, `safesearch` and `time_range`.
- Every failure the user can act on comes with a clear error message:
  - the URL is missing or invalid
  - JSON output is not enabled on the instance (HTTP 403)
  - the request was rate-limited (HTTP 429)
  - the request timed out
  - the instance returned a non-JSON response
- **No runtime dependencies.** The plugin uses the platform `fetch`, `URL` and `AbortSignal`. `@opencode/plugin` is imported for types only, because `Plugin.define` just returns its argument.
- Dev setup:
  - a container for install, typecheck and test
  - unit tests against a local stub HTTP server
  - an optional integration test against a real SearXNG container
  - a Trivy scan target
  - a README with SearXNG and opencode setup

## Capabilities

### New Capabilities
- `searxng-websearch`: covers how opencode web searches are served by a self-hosted SearXNG instance: provider registration, configuration, the request sent to SearXNG, result mapping, and error reporting.

### Modified Capabilities
<!-- none: no existing specs -->

## Impact

- **New code:** `src/index.ts` holds the plugin entry and options, and `src/searxng.ts` holds the SearXNG client and result mapping. Tests go in `test/`.
- **Package metadata:**
  - `package.json` is ESM and exports TypeScript source directly, as the opencode plugin docs show.
  - It declares compatibility with `@opencode/plugin` `>=2.4.0 <3` as an optional peer dependency.
  - Dev dependencies: `@opencode/plugin`, used for types only; `typescript`; and `@types/bun`.
- **Tooling:** a `Containerfile` and `Makefile` targets for `install`, `typecheck`, `test`, `integration` and `scan`.
- **Users:** need a SearXNG instance with `json` in `search.formats`. If its limiter is enabled, the opencode host must also be allowlisted.
- **Out of scope:**
  - a separate custom tool with extra arguments such as categories or page number for the model
  - HTML scraping of instances without JSON enabled
  - authentication headers for SearXNG behind a proxy that requires auth
  - result caching
  - any changes to opencode itself
