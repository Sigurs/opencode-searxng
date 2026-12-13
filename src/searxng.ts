import type { WebSearch } from "@opencode/plugin"

export type Params = Readonly<Record<string, string | number | boolean>>

export interface Options {
  /** Instance base URL, always ending in "/". */
  readonly base: URL
  readonly limit: number
  readonly timeout: number
  readonly params: Params
}

function invalid(option: string, value: unknown, expected: string): never {
  throw new Error(`searxng: option "${option}" ${expected}, got ${JSON.stringify(value)}`)
}

function positiveInteger(raw: Readonly<Record<string, unknown>>, option: string, fallback: number): number {
  const value = raw[option]
  if (value === undefined) return fallback
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    invalid(option, value, "must be a positive integer")
  }
  return value
}

export function parseOptions(raw: Readonly<Record<string, unknown>>): Options {
  const url = raw.url
  if (url === undefined) {
    throw new Error('searxng: option "url" is required: the base URL of your SearXNG instance')
  }
  const base = typeof url === "string" && URL.canParse(url) ? new URL(url) : undefined
  if (base === undefined || (base.protocol !== "http:" && base.protocol !== "https:")) {
    invalid("url", url, "must be an absolute http or https URL")
  }
  if (!base.pathname.endsWith("/")) base.pathname += "/"

  const params = raw.params === undefined ? {} : raw.params
  if (
    typeof params !== "object" ||
    params === null ||
    Array.isArray(params) ||
    !Object.values(params).every((v) => ["string", "number", "boolean"].includes(typeof v))
  ) {
    invalid("params", params, "must be an object of string, number or boolean values")
  }

  return {
    base,
    limit: positiveInteger(raw, "limit", 10),
    timeout: positiveInteger(raw, "timeout", 10000),
    params: params as Params,
  }
}

export function buildUrl(options: Options, query: string): URL {
  const url = new URL("search", options.base)
  for (const [key, value] of Object.entries(options.params)) url.searchParams.set(key, String(value))
  // Set last so `params` can never override them.
  url.searchParams.set("q", query)
  url.searchParams.set("format", "json")
  return url
}

interface RawResult {
  readonly url?: unknown
  readonly title?: unknown
  readonly content?: unknown
  readonly publishedDate?: unknown
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value !== ""
}

export function mapResults(results: readonly unknown[], limit: number): WebSearch.Result[] {
  const mapped: WebSearch.Result[] = []
  for (const item of results) {
    if (mapped.length >= limit) break
    const raw = item as RawResult | null
    if (!nonEmpty(raw?.url)) continue
    const result: { url: string; title?: string; content?: string; time: { published?: number } } = {
      url: raw.url,
      time: {},
    }
    if (nonEmpty(raw.title)) result.title = raw.title
    if (nonEmpty(raw.content)) result.content = raw.content
    const published = typeof raw.publishedDate === "string" ? Date.parse(raw.publishedDate) : NaN
    if (Number.isFinite(published)) result.time.published = published
    mapped.push(result)
  }
  return mapped
}

export async function search(options: Options, query: string, signal: AbortSignal): Promise<WebSearch.Result[]> {
  const where = `SearXNG at ${options.base.href}`
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "opencode-searxng" }
  if (options.params.language !== undefined) headers["Accept-Language"] = String(options.params.language)

  const timeout = AbortSignal.timeout(options.timeout)
  let status: number
  let body: string
  try {
    const response = await fetch(buildUrl(options, query), { headers, signal: AbortSignal.any([signal, timeout]) })
    status = response.status
    body = await response.text()
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (timeout.aborted) throw new Error(`${where}: timed out after ${options.timeout} ms`)
    const cause = error instanceof Error ? error.message : String(error)
    throw new Error(`${where}: request failed: ${cause}`, { cause: error })
  }

  if (status === 403) {
    throw new Error(
      `${where}: HTTP 403 Forbidden. JSON output may be disabled: add "json" to search.formats in the instance's settings.yml`,
    )
  }
  if (status === 429) {
    throw new Error(
      `${where}: HTTP 429 Too Many Requests. The instance's limiter rate-limited this request: allowlist the opencode host with pass_ip in limiter.toml`,
    )
  }
  if (status < 200 || status >= 300) throw new Error(`${where}: HTTP ${status}`)

  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    json = undefined
  }
  const results = (json as { results?: unknown } | null | undefined)?.results
  if (!Array.isArray(results)) throw new Error(`${where}: response was not a SearXNG JSON result`)
  return mapResults(results, options.limit)
}
