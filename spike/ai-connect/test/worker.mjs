import { createWorker } from '../dist/worker.js'
export { Summary } from '../dist/worker.js'

const worker = createWorker('http://127.0.0.1:8793')
const encode = value => btoa(value).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

// 僅測試入口載入。所有對外 fetch 都由這裡攔截。
globalThis.fetch = async (url, options) => {
  const request = new Request(url, options)
  if (String(url) === 'https://client.example/claude') {
    return Response.json({
      client_id: String(url),
      client_name: 'Claude',
      redirect_uris: ['http://localhost:9999/callback', 'https://claude.ai/api/mcp/auth_callback'],
      token_endpoint_auth_method: 'none',
    })
  }
  if (String(url) !== 'https://oauth2.googleapis.com/token') throw new Error('Unexpected fetch')
  if (request.redirect !== 'manual') throw new Error('Unexpected redirect mode')
  const form = options.body
  const { nonce, challenge, overrides } = JSON.parse(atob(form.get('code')))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(form.get('code_verifier')))
  if (encode(String.fromCharCode(...new Uint8Array(digest))) !== challenge ||
      form.get('redirect_uri') !== 'http://127.0.0.1:8793/google/callback' ||
      form.get('client_id') !== 'fixture-client' || form.get('client_secret') !== 'fixture-secret') {
    return new Response(null, { status: 400 })
  }
  const claims = {
    sub: 'fictional-subject',
    email: 'OWNER@example.invalid',
    email_verified: true,
    aud: 'fixture-client',
    iss: 'https://accounts.google.com',
    nonce,
    exp: Date.now() / 1000 + 600,
    ...overrides,
  }
  const id_token = 'fixture.' + encode(JSON.stringify(claims)) + '.fixture'
  if (overrides.tokenRedirect) {
    return Response.json({ id_token, email: claims.email }, {
      status: 307, headers: { Location: 'https://example.invalid/token' },
    })
  }
  return Response.json({ id_token })
}

export default {
  fetch(request, env, ctx) {
    const missing = request.headers.get('x-fixture-missing')
    return worker.fetch(request, {
      ...env,
      GOOGLE_CLIENT_ID: 'fixture-client',
      GOOGLE_CLIENT_SECRET: 'fixture-secret',
      ALLOWED_EMAILS: 'owner@example.invalid',
      TEST_ADMIN_KEY: 'fixture-admin',
      TEST_ENABLED: 'true',
      ...(missing && { [missing]: undefined }),
    }, ctx)
  },
}
