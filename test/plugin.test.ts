import { afterEach, expect, test } from "bun:test"
import type { Plugin, WebSearch } from "@opencode/plugin"
import plugin from "../src/index.ts"
import { json, stub } from "./stub.ts"

// What the plugin passes to editor.add (not exported by @opencode/plugin).
interface Definition {
  id: string
  name: string
  execute(input: { query: string }, context: { signal: AbortSignal }): Promise<readonly WebSearch.Result[]>
}

/** Just enough of the plugin context for this plugin: options and the websearch domain. */
function fakeContext(options: Record<string, unknown>) {
  const added: Definition[] = []
  let defaultSet = false
  let disposed = false
  const editor = {
    add: (definition: Definition) => void added.push(definition),
    default: { get: () => undefined, set: () => void (defaultSet = true) },
  }
  const ctx = {
    options,
    websearch: {
      transform: async (callback: (e: typeof editor) => void) => {
        callback(editor)
        return { dispose: async () => void (disposed = true) }
      },
    },
  } as unknown as Plugin.Context
  return { ctx, added, defaultSet: () => defaultSet, disposed: () => disposed }
}

let server: ReturnType<typeof stub> | undefined
afterEach(() => server?.stop())

test("registers the SearXNG provider without changing the default", async () => {
  const fake = fakeContext({ url: "https://search.example.org" })
  await plugin.setup(fake.ctx)
  expect(plugin.id).toBe("searxng")
  expect(fake.added.map(({ id, name }) => ({ id, name }))).toEqual([{ id: "searxng", name: "SearXNG" }])
  expect(fake.defaultSet()).toBe(false)
})

test("execute searches the configured instance", async () => {
  server = stub(() => json({ results: [{ url: "https://a.example", title: "A" }] }))
  const fake = fakeContext({ url: server.url })
  await plugin.setup(fake.ctx)
  const results = await fake.added[0]!.execute({ query: "hello" }, { signal: new AbortController().signal })
  expect(results).toEqual([{ url: "https://a.example", title: "A", time: {} }])
  expect(new URL(server.requests[0]!.url).searchParams.get("q")).toBe("hello")
})

test("cleanup disposes the registration", async () => {
  const fake = fakeContext({ url: "https://search.example.org" })
  const cleanup = await plugin.setup(fake.ctx)
  await cleanup?.()
  expect(fake.disposed()).toBe(true)
})

test("setup fails on invalid options and registers nothing", async () => {
  const fake = fakeContext({ url: "searx.local" })
  await expect(plugin.setup(fake.ctx)).rejects.toThrow('option "url"')
  expect(fake.added).toEqual([])
})
