type Context = {
  request: Request
  env: { PLAYER: { fetch(request: Request): Promise<Response> } }
}

// Keep anonymous cookies first-party. Only public routes reach the service binding.
export function onRequest({ request, env }: Context) {
  const url = new URL(request.url)
  if (url.hostname !== 'ttpd.pages.dev' || !url.pathname.startsWith('/api/public/'))
    return new Response(null, { status: 404 })
  return env.PLAYER.fetch(request)
}
