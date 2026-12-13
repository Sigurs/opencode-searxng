/** A real local HTTP server standing in for a SearXNG instance. */
export function stub(handler: (request: Request) => Response | Promise<Response>) {
  // Copies: Bun reuses Request objects once the handler has returned.
  const requests: { method: string; url: string; headers: Headers }[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      requests.push({ method: request.method, url: request.url, headers: new Headers(request.headers) })
      return handler(request)
    },
  })
  return { url: server.url.href, requests, stop: () => server.stop(true) }
}

export const json = (body: unknown, status = 200) => Response.json(body, { status })
