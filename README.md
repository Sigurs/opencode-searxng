# @sigurs/opencode-searxng

An [opencode](https://opencode.ai) plugin that lets opencode's built-in `websearch` tool use your own [SearXNG](https://docs.searxng.org) instance. You don't need a paid search API or any API keys.

The plugin adds a web search provider named `searxng`. Agents keep using the normal `websearch` tool, and it sends their queries to your instance.

The plugin has no runtime dependencies.

**Requirements:**
- opencode `>=2.4.0 <3`
- a SearXNG instance with JSON output enabled

## 1. Enable JSON output in SearXNG

SearXNG serves HTML only by default. Add `json` to `search.formats` in the instance's `settings.yml`, then restart it:

```yaml
search:
  formats:
    - html
    - json
```

### If the limiter is enabled

If the instance runs with `server.limiter: true`, its bot detection may block or rate-limit the plugin. To prevent that, add the IP of the machine running opencode to `pass_ip` in `limiter.toml`:

```toml
[botdetection.ip_lists]
pass_ip = [
  "192.168.1.10",  # the machine running opencode
]
```

## 2. Configure opencode

Add the plugin to `opencode.jsonc` and select it as the web search provider:

```jsonc
{
  "plugins": [
    {
      "package": "@sigurs/opencode-searxng",
      "options": {
        "url": "https://search.example.org",
        "params": { "language": "en", "safesearch": 1 }
      }
    }
  ],
  "websearch": { "provider": "searxng" }
}
```

The plugin only adds the provider. It never changes which provider opencode uses, so you need the `"websearch"` line to switch to it.

You can also load the plugin without publishing or installing it from npm. Clone this repository and point `"package"` at the local folder, for example `"./plugins/opencode-searxng"`.

### Options

| Option    | Required | Default | Description |
|-----------|----------|---------|-------------|
| `url`     | yes      |         | Base URL of the SearXNG instance, `http` or `https`. A sub-path such as `https://example.org/searx` is supported. |
| `limit`   | no       | `10`    | Maximum number of results returned per search (positive integer). |
| `timeout` | no       | `10000` | Request timeout in milliseconds (positive integer). |
| `params`  | no       | `{}`    | Extra SearXNG [search parameters](https://docs.searxng.org/dev/search_api.html) sent with every query. Values must be strings, numbers or booleans. `q` and `format` are always set by the plugin. |

Useful `params`:

| Param        | Example        | Effect |
|--------------|----------------|--------|
| `language`   | `"de"`         | Result language. The plugin also sends it as the `Accept-Language` header. |
| `categories` | `"it,science"` | Comma-separated SearXNG categories. |
| `engines`    | `"duckduckgo,wikipedia"` | Comma-separated engines to query. |
| `safesearch` | `0`, `1`, `2`  | None, moderate or strict, for engines that support it. |
| `time_range` | `"month"`      | `day`, `month` or `year`, for engines that support it. |

Agents can't set these parameters per search, because opencode's `websearch` tool passes only the query. SearXNG syntax inside the query still works, for example `!wp rust` or `site:docs.rs tokio`.

## Troubleshooting

Configuration errors start with `searxng: option …` and stop the plugin from loading. Search errors start with `SearXNG at <url>:`.

| Error | Fix |
|-------|-----|
| `option "url" is required` | Add `"url"` to the plugin's `options`. |
| `option "url" must be an absolute http or https URL` | Include the scheme, for example `https://search.example.org`. |
| `option "limit"` / `option "timeout" must be a positive integer` | Use a whole number above 0, without quotes. |
| `option "params" must be an object of string, number or boolean values` | Use a flat object, for example `{ "language": "en" }`. |
| `HTTP 403 Forbidden. JSON output may be disabled` | Add `json` to `search.formats` (see step 1). |
| `HTTP 429 Too Many Requests` | The instance's limiter blocked the request. Allowlist the opencode host with `pass_ip`, see [If the limiter is enabled](#if-the-limiter-is-enabled). |
| `HTTP <status>` | Check the instance's logs. |
| `response was not a SearXNG JSON result` | `url` probably points to something other than a SearXNG instance, such as a login page in front of it. |
| `request failed: …` | The instance is unreachable. Check the URL, DNS and TLS. |
| `timed out after N ms` | The instance or its engines are slow. Raise `timeout` or use fewer `engines`. |

## Development

Everything runs in containers through `podman`. Nothing is installed on the host.

```sh
make install     # bun install --frozen-lockfile
make typecheck   # tsc --noEmit
make test        # bun test (unit tests against a local stub server)
make integration # starts a pinned SearXNG container and runs one real search
make scan        # Trivy scan of the source, dependencies and dev image
```

## Releasing

Bump `version` in `package.json`, commit, then push a tag that matches it:

```sh
git tag v<version>
git push origin v<version>
```

The tag starts `.github/workflows/publish.yml`, which runs the checks above (except `make integration`) and publishes to npm with provenance.

## License

MIT
