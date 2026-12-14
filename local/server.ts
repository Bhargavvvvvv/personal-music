import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { api } from './library'
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.txt': 'text/plain',
}
const port = Number(process.env.PORT || 4313)
createServer(async (req, res) => {
  try {
    const path = new URL(req.url!, 'http://127.0.0.1').pathname
    if (path.startsWith('/api/')) return await api(req, res)
    const asset = path === '/' ? '/index.html' : path
    if (!/^\/(assets\/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(asset)) throw Error()
    const data = await readFile('dist' + asset)
    res.setHeader('Content-Type', types[extname(asset)] || 'application/octet-stream')
    res.end(data)
  } catch {
    res.statusCode = 404
    res.end()
  }
}).listen(port, '127.0.0.1', () => console.log('TTPD at http://127.0.0.1:' + port))
