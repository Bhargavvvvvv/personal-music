import { stream } from './stream'
import { auth, logout, session, type Env } from './auth'
import { fileFor, indexFile, library, media, scan, ServiceError } from './drive'
function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin' },
  })
}
export default {
  async fetch(req: Request, env: Env) {
    const { pathname, origin } = new URL(req.url)
    try {
      if (
        !env.DB ||
        !env.GOOGLE_CLIENT_ID ||
        !env.GOOGLE_CLIENT_SECRET ||
        !env.OWNER_EMAIL ||
        !env.DRIVE_FOLDER_ID ||
        !env.DRIVE_SERVICE_ACCOUNT
      )
        return json({ error: 'Private cloud setup is incomplete. Check the Worker bindings.' }, 503)
      if (pathname.startsWith('/api/public/')) return await stream(req, env)
      if (pathname.startsWith('/auth/') && req.method === 'GET') return await auth(req, env)
      const key = await session(req, env)
      if (pathname === '/api/player' && req.method === 'GET')
        return key ? json(await library(env)) : await stream(req, env)
      if (!key) return json({ error: 'Please sign in.' }, 401)
      const post = req.method === 'POST'
      if (post && (req.headers.get('Origin') !== origin || req.headers.get('X-TTPD') !== '1'))
        return json({ error: 'Request blocked.' }, 403)
      if (post && pathname === '/api/logout') return await logout(key, env)
      if (post && pathname === '/api/sync') {
        await scan(env)
        return json(await library(env))
      }
      if (req.method === 'GET' && pathname === '/api/library') return json(await library(env))
      const match = /^\/api\/(art|audio|index)\/([a-zA-Z0-9_-]+)$/.exec(pathname)
      if (match) {
        const [, op, id] = match
        const file = await fileFor(env, id)
        if (file && op === 'index' && post) {
          await indexFile(env, file)
          return json({ ok: true })
        }
        if (file?.metadata && op !== 'index' && ['GET', 'HEAD'].includes(req.method))
          return await media(env, file, req, op === 'art')
      }
      return json({ error: 'Not found.' }, 404)
    } catch (e) {
      return json(
        {
          error:
            e instanceof ServiceError
              ? e.message
              : 'Cloud request failed. Check the database and Worker settings.',
        },
        502,
      )
    }
  },
}
