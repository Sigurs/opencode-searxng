import { expect, test } from "bun:test"
import { parseOptions, search } from "../../src/searxng.ts"

// Runs only from `make integration`, which starts a real SearXNG and sets SEARXNG_URL.
const url = process.env.SEARXNG_URL

async function waitUntilReady(base: string) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const ok = await fetch(new URL("healthz", base)).then((r) => r.ok, () => false)
    if (ok) return
    await Bun.sleep(500)
  }
  throw new Error(`SearXNG at ${base} did not become ready`)
}

test.skipIf(!url)(
  "real SearXNG returns mapped results",
  async () => {
    await waitUntilReady(url!)
    const options = parseOptions({ url, limit: 5, timeout: 20_000, params: { engines: "wikipedia" } })
    const results = await search(options, "SearXNG", new AbortController().signal)
    expect(results.length).toBeGreaterThan(0)
    expect(results.length).toBeLessThanOrEqual(5)
    for (const result of results) expect(result.url).toMatch(/^https?:\/\//)
  },
  90_000,
)
