import { authenticateMapsRequest } from './maps-auth.mjs'
import { readMapsRequest } from './maps-request.mjs'

export const isMapsRoute = path => path === '/maps/jobs' || path === '/maps/job'
const authErrors = { 401: 'invalid_token', 403: 'forbidden', 503: 'auth_unavailable' }

export async function handleMapsRequest(request, pathname, headers, env, upstream) {
  const method = pathname === '/maps/jobs' ? 'POST' : 'GET'
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', `${method}, OPTIONS`)
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    return new Response(null, { status: 204, headers })
  }

  headers.set('Content-Type', 'application/json; charset=utf-8')
  const reply = (body, status) => new Response(JSON.stringify(body), { status, headers })
  if (request.method !== method) return reply({ error: 'method_denied' }, 405)
  const authStatus = await authenticateMapsRequest(request, upstream)
  if (authStatus !== 200) return reply({ error: authErrors[authStatus] }, authStatus)

  const input = method === 'POST' ? await readMapsRequest(request) : null
  if (method === 'POST' && !input) return reply({ error: 'invalid_request' }, 400)
  if (!env.GITHUB_MAPS_TOKEN) return reply({ error: 'not_configured' }, 503)
  try {
    const coordinator = env.MAPS_JOBS.getByName('global')
    const { status, body } = method === 'POST' ? await coordinator.start(input) : await coordinator.recent()
    return reply(body, status)
  } catch {
    return reply({ error: 'github_unavailable' }, 503)
  }
}
