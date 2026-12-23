const root = new URL(".", import.meta.url).pathname
const port = Number(process.env.PREVIEW_PORT ?? "4174")

Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(request) {
    const url = new URL(request.url)
    const path = url.pathname === "/" ? "/index.html" : url.pathname
    const file = Bun.file(`${root}${path}`)
    if (await file.exists()) return new Response(file)
    return new Response("not found", { status: 404 })
  },
})

console.log(`preview ready http://127.0.0.1:${port}/`)
