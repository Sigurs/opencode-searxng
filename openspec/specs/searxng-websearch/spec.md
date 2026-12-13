# searxng-websearch Specification

## Purpose

Lets opencode's built-in web search use a self-hosted SearXNG instance as its provider, so agents can search the web without a paid search API or API keys.

## Requirements

### Requirement: Register SearXNG as a web search provider
When loaded, the plugin SHALL register a web search provider with opencode with id `searxng` and display name `SearXNG`. It SHALL NOT change the user's web search provider selection.

#### Scenario: Provider is available after load
- **WHEN** opencode loads the plugin with a valid `url` option
- **THEN** opencode's list of web search providers includes one with id `searxng` and name `SearXNG`

#### Scenario: Selected provider serves searches
- **GIVEN** the plugin is loaded and the opencode config sets `"websearch": { "provider": "searxng" }`
- **WHEN** an agent calls the `websearch` tool with a query
- **THEN** the query is sent to the configured SearXNG instance and its results are returned

#### Scenario: Selection is left to the user
- **GIVEN** the opencode config selects a different web search provider
- **WHEN** the plugin is loaded
- **THEN** the selected provider stays in effect

### Requirement: Instance URL configuration
The plugin SHALL read the SearXNG base URL from the required `url` plugin option. The value MUST be an absolute `http` or `https` URL, and any path in it SHALL be kept as the instance's base path.

#### Scenario: Missing url
- **WHEN** opencode loads the plugin without a `url` option
- **THEN** plugin load fails with an error that names the `url` option

#### Scenario: Invalid url
- **WHEN** the `url` option is not an absolute `http` or `https` URL (for example `searx.local` or `ftp://host`)
- **THEN** plugin load fails with an error that names the `url` option and shows the invalid value

#### Scenario: Instance under a sub-path
- **GIVEN** `url` is `https://example.org/searx` or `https://example.org/searx/`
- **WHEN** a search runs
- **THEN** the request goes to `https://example.org/searx/search`

### Requirement: Numeric options
The plugin SHALL accept two optional numeric options:
- `limit`: maximum results returned, default 10.
- `timeout`: request timeout in milliseconds, default 10000.

Each value MUST be a positive integer.

#### Scenario: Defaults apply
- **WHEN** `limit` and `timeout` are not set
- **THEN** at most 10 results are returned, and a request is abandoned after 10000 ms

#### Scenario: Invalid numeric option
- **WHEN** `limit` or `timeout` is set to something other than a positive integer (for example `0`, `-1`, `2.5` or `"10"`)
- **THEN** plugin load fails with an error that names the option and shows the invalid value

### Requirement: SearXNG request
For each search, the plugin SHALL send an HTTP GET to `<url>/search` with:
- `q` set to the search query
- `format` set to `json`
- each entry of the optional `params` plugin option as a query parameter

#### Scenario: Query and format are sent
- **WHEN** a search for `rust async traits` runs
- **THEN** the request URL's query string has `q=rust async traits` and `format=json`

#### Scenario: Extra parameters are passed through
- **GIVEN** `params` is `{ "language": "de", "categories": "it,science", "safesearch": 1 }`
- **WHEN** a search runs
- **THEN** the request has `language=de`, `categories=it,science` and `safesearch=1` as query parameters

#### Scenario: Reserved parameters cannot be overridden
- **GIVEN** `params` contains `q` or `format`
- **WHEN** a search runs
- **THEN** `q` is the search query and `format` is `json`

#### Scenario: Invalid params option
- **WHEN** `params` is set to something other than an object whose values are strings, numbers or booleans
- **THEN** plugin load fails with an error that names the `params` option

### Requirement: Result mapping
The plugin SHALL turn each SearXNG result that has a non-empty `url` into an opencode web search result, keeping SearXNG's order. It SHALL return at most `limit` results.

#### Scenario: Full result
- **GIVEN** a SearXNG result has `url`, `title`, `content` and `publishedDate` `2026-11-02`
- **WHEN** it is mapped
- **THEN** the opencode result has the same `url`, `title` and `content`, and `time.published` is that instant in epoch milliseconds

#### Scenario: Optional fields absent or empty
- **GIVEN** a SearXNG result has a `url` but an empty or missing `title` or `content`, and a missing, null or unparseable `publishedDate`
- **WHEN** it is mapped
- **THEN** the opencode result has the `url`, leaves out the empty fields, and has an empty `time` object

#### Scenario: Result without url
- **GIVEN** a SearXNG result has no `url` or an empty one
- **WHEN** results are mapped
- **THEN** that result is left out

#### Scenario: More results than the limit
- **GIVEN** `limit` is 5 and SearXNG returns 20 results
- **WHEN** a search runs
- **THEN** the first 5 results, in SearXNG's order, are returned

#### Scenario: No results
- **WHEN** SearXNG returns an empty `results` list
- **THEN** the search succeeds with an empty result list

### Requirement: Error reporting
A failed search SHALL raise an error naming the instance URL and saying what went wrong. Where the instance's configuration is the likely cause, the error SHALL say how to fix it.

#### Scenario: JSON format disabled
- **WHEN** the instance responds with HTTP 403
- **THEN** the error says JSON output may be disabled and that `json` must be added to `search.formats` in the instance's `settings.yml`

#### Scenario: Rate limited
- **WHEN** the instance responds with HTTP 429
- **THEN** the error says the request was rate-limited by the instance's limiter and that the opencode host can be allowlisted with `pass_ip` in `limiter.toml`

#### Scenario: Other HTTP error
- **WHEN** the instance responds with any other non-2xx status
- **THEN** the error includes the HTTP status code

#### Scenario: Response is not SearXNG JSON
- **WHEN** a 2xx response body is not JSON, or is JSON without a `results` array
- **THEN** the error says the response was not a SearXNG JSON result

#### Scenario: Instance unreachable
- **WHEN** the request fails at the network level (DNS, connection refused, TLS)
- **THEN** the error names the instance URL and includes the underlying cause

### Requirement: Timeout and cancellation
The plugin SHALL abort the HTTP request when the configured timeout elapses or when opencode cancels the search, whichever comes first.

#### Scenario: Timeout
- **GIVEN** `timeout` is 2000
- **WHEN** the instance has not responded after 2000 ms
- **THEN** the request is aborted and the search fails with an error saying it timed out after 2000 ms

#### Scenario: Cancellation by opencode
- **WHEN** opencode cancels the search while the request is in flight
- **THEN** the request is aborted and the search ends without waiting for the instance
