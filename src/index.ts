import type { Plugin } from "@opencode/plugin"
import { parseOptions, search } from "./searxng.ts"

// A plain object instead of Plugin.define(), which only returns its argument:
// importing it would make @opencode/plugin a runtime dependency.
export default {
  id: "searxng",
  async setup(ctx) {
    const options = parseOptions(ctx.options)
    const registration = await ctx.websearch.transform((editor) => {
      editor.add({
        id: "searxng",
        name: "SearXNG",
        execute: (input, { signal }) => search(options, input.query, signal),
      })
    })
    return registration.dispose
  },
} satisfies Plugin.Plugin
