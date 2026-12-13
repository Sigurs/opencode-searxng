import { describe, expect, test } from "bun:test"
import { buildUrl, parseOptions } from "../src/searxng.ts"

const url = "https://search.example.org"

describe("url option", () => {
  test("missing url fails and names the option", () => {
    expect(() => parseOptions({})).toThrow('option "url" is required')
  })

  for (const bad of ["searx.local", "ftp://host", 42, ""]) {
    test(`invalid url ${JSON.stringify(bad)} fails with option name and value`, () => {
      expect(() => parseOptions({ url: bad })).toThrow(`option "url" must be an absolute http or https URL, got ${JSON.stringify(bad)}`)
    })
  }

  for (const base of ["https://example.org/searx", "https://example.org/searx/"]) {
    test(`instance under a sub-path (${base})`, () => {
      expect(buildUrl(parseOptions({ url: base }), "x").pathname).toBe("/searx/search")
    })
  }

  test("instance at the root", () => {
    expect(buildUrl(parseOptions({ url }), "x").href).toStartWith("https://search.example.org/search?")
  })
})

describe("numeric options", () => {
  test("defaults", () => {
    const options = parseOptions({ url })
    expect(options.limit).toBe(10)
    expect(options.timeout).toBe(10000)
  })

  test("explicit values", () => {
    const options = parseOptions({ url, limit: 3, timeout: 2000 })
    expect(options.limit).toBe(3)
    expect(options.timeout).toBe(2000)
  })

  for (const option of ["limit", "timeout"]) {
    for (const bad of [0, -1, 2.5, "10", null]) {
      test(`${option}=${JSON.stringify(bad)} fails with option name and value`, () => {
        expect(() => parseOptions({ url, [option]: bad })).toThrow(
          `option "${option}" must be a positive integer, got ${JSON.stringify(bad)}`,
        )
      })
    }
  }
})

describe("params option and request URL", () => {
  test("query and format are sent", () => {
    const sent = buildUrl(parseOptions({ url }), "rust async traits").searchParams
    expect(sent.get("q")).toBe("rust async traits")
    expect(sent.get("format")).toBe("json")
  })

  test("extra parameters are passed through", () => {
    const params = { language: "de", categories: "it,science", safesearch: 1 }
    const sent = buildUrl(parseOptions({ url, params }), "x").searchParams
    expect(sent.get("language")).toBe("de")
    expect(sent.get("categories")).toBe("it,science")
    expect(sent.get("safesearch")).toBe("1")
  })

  test("reserved parameters cannot be overridden", () => {
    const sent = buildUrl(parseOptions({ url, params: { q: "other", format: "html" } }), "mine").searchParams
    expect(sent.getAll("q")).toEqual(["mine"])
    expect(sent.getAll("format")).toEqual(["json"])
  })

  for (const bad of [[], "language=de", null, { engines: ["a"] }, { language: { code: "de" } }]) {
    test(`params=${JSON.stringify(bad)} fails and names the option`, () => {
      expect(() => parseOptions({ url, params: bad })).toThrow('option "params" must be an object')
    })
  }
})
