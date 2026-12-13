import { afterEach, expect, test } from "bun:test"
import { parseOptions, search } from "../src/searxng.ts"
import { json, stub } from "./stub.ts"

let server: ReturnType<typeof stub> | undefined
afterEach(() => server?.stop())

const never = new AbortController().signal
const serve = (handler: Parameters<typeof stub>[0]) => (server = stub(handler))

test("sends the request and maps the response", async () => {
  const { url, requests } = serve(() =>
    json({ results: [{ url: "https://a.example", title: "A", content: "about a" }, { url: "https://b.example" }] }),
  )
  const options = parseOptions({ url: `${url}searx`, limit: 1, params: { language: "de" } })

  const results = await search(options, "rust async", never)

  expect(results).toEqual([{ url: "https://a.example", title: "A", content: "about a", time: {} }])
  const sent = new URL(requests[0]!.url)
  expect(requests[0]!.method).toBe("GET")
  expect(sent.pathname).toBe("/searx/search")
  expect(sent.searchParams.get("q")).toBe("rust async")
  expect(sent.searchParams.get("format")).toBe("json")
  expect(requests[0]!.headers.get("accept")).toBe("application/json")
  expect(requests[0]!.headers.get("user-agent")).toBe("opencode-searxng")
  expect(requests[0]!.headers.get("accept-language")).toBe("de")
})

test("no Accept-Language without a language param", async () => {
  const { url, requests } = serve(() => json({ results: [] }))
  expect(await search(parseOptions({ url }), "x", never)).toEqual([])
  expect(requests[0]!.headers.has("accept-language")).toBe(false)
})

test("403 explains how to enable JSON output", async () => {
  const { url } = serve(() => new Response("Forbidden", { status: 403 }))
  await expect(search(parseOptions({ url }), "x", never)).rejects.toThrow(
    `SearXNG at ${url}: HTTP 403 Forbidden. JSON output may be disabled: add "json" to search.formats`,
  )
})

test("429 explains the limiter and pass_ip", async () => {
  const { url } = serve(() => new Response("Too Many Requests", { status: 429 }))
  await expect(search(parseOptions({ url }), "x", never)).rejects.toThrow(
    `SearXNG at ${url}: HTTP 429 Too Many Requests. The instance's limiter rate-limited this request: allowlist the opencode host with pass_ip in limiter.toml`,
  )
})

test("other HTTP errors include the status code", async () => {
  const { url } = serve(() => new Response("oops", { status: 502 }))
  await expect(search(parseOptions({ url }), "x", never)).rejects.toThrow(`SearXNG at ${url}: HTTP 502`)
})

for (const [name, response] of [
  ["HTML body", () => new Response("<html></html>", { headers: { "content-type": "text/html" } })],
  ["JSON without results", () => json({ answers: [] })],
  ["JSON null", () => json(null)],
] as const) {
  test(`${name} is reported as not SearXNG JSON`, async () => {
    const { url } = serve(response)
    await expect(search(parseOptions({ url }), "x", never)).rejects.toThrow(
      `SearXNG at ${url}: response was not a SearXNG JSON result`,
    )
  })
}

test("unreachable instance names the URL and the cause", async () => {
  const { url, stop } = serve(() => json({ results: [] }))
  stop()
  server = undefined
  const error = await search(parseOptions({ url }), "x", never).catch((e: Error) => e)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toStartWith(`SearXNG at ${url}: request failed: `)
  expect((error as Error).cause).toBeDefined()
})

test("timeout aborts the request", async () => {
  const { url } = serve(() => new Promise<Response>(() => {}))
  const started = performance.now()
  await expect(search(parseOptions({ url, timeout: 50 }), "x", never)).rejects.toThrow(
    `SearXNG at ${url}: timed out after 50 ms`,
  )
  expect(performance.now() - started).toBeLessThan(2000)
})

test("cancellation by opencode aborts the request with its reason", async () => {
  const { url } = serve(() => new Promise<Response>(() => {}))
  const controller = new AbortController()
  const reason = new Error("cancelled by user")
  setTimeout(() => controller.abort(reason), 20)
  const started = performance.now()
  const error = await search(parseOptions({ url, timeout: 5000 }), "x", controller.signal).catch((e) => e)
  expect(error).toBe(reason)
  expect(performance.now() - started).toBeLessThan(2000)
})
