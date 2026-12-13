import { expect, test } from "bun:test"
import { mapResults } from "../src/searxng.ts"

test("full result", () => {
  const [result] = mapResults(
    [{ url: "https://a.example", title: "A", content: "about a", publishedDate: "2026-11-02", engine: "x" }],
    10,
  )
  expect(result).toEqual({
    url: "https://a.example",
    title: "A",
    content: "about a",
    time: { published: Date.UTC(2026, 10, 2) },
  })
})

test("optional fields absent or empty", () => {
  const results = mapResults(
    [
      { url: "https://a.example", title: "", content: null, publishedDate: null },
      { url: "https://b.example", publishedDate: "not a date" },
      { url: "https://c.example" },
    ],
    10,
  )
  expect(results).toEqual([
    { url: "https://a.example", time: {} },
    { url: "https://b.example", time: {} },
    { url: "https://c.example", time: {} },
  ])
})

test("results without url are left out", () => {
  const results = mapResults([{ title: "no url" }, { url: "" }, { url: 5 }, null, { url: "https://ok.example" }], 10)
  expect(results.map((r) => r.url)).toEqual(["https://ok.example"])
})

test("more results than the limit keeps the first ones in order", () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ url: `https://${i}.example` }))
  expect(mapResults(many, 5).map((r) => r.url)).toEqual([0, 1, 2, 3, 4].map((i) => `https://${i}.example`))
})

test("no results", () => {
  expect(mapResults([], 10)).toEqual([])
})
