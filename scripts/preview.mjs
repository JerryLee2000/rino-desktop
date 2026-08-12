import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const root = process.env.GROK_WORKBENCH_PREVIEW_ROOT || join(projectRoot, 'dist', 'renderer')
const port = Number(process.env.GROK_WORKBENCH_PREVIEW_PORT ?? 4173)
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  const relativePath = normalize(pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''))
  const requested = join(root, relativePath)

  const boundary = relative(resolve(root), resolve(requested))
  if (boundary.startsWith('..') || isAbsolute(boundary)) {
    response.writeHead(403).end('Forbidden')
    return
  }

  try {
    const info = await stat(requested)
    if (!info.isFile()) throw new Error('Not a file')
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': contentTypes[extname(requested)] ?? 'application/octet-stream',
    })
    createReadStream(requested).pipe(response)
  } catch {
    response.writeHead(404).end('Not found')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`rino preview: http://127.0.0.1:${port}`)
})
