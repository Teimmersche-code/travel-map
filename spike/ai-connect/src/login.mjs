export const callback = 'https://claude.ai/api/mcp/auth_callback'
export const scope = 'summary:read'

const escape = text => text.replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';')
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
const hash = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

function consentPage(details, handle) {
  const publisher = details.clientDomain
    ? `發布網域：${escape(details.clientDomain)}`
    : '連接器自行提供名稱，請確認是你剛才在 Claude 加入的連接器。'
  return `<!doctype html>
<html lang="zh-Hant">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="stylesheet" href="/paste/page.css">
<title>授權讀取行程摘要</title>
<main>
  <h1>允許 Claude 讀取行程摘要？</h1>
  <p>連接器：<bdi>${escape(details.clientName)}</bdi></p>
  <p>${publisher}</p>
  <p>Claude 可讀取一份虛構的 12 天行程摘要，包括每日行程、交通、機票、住宿、票券和成本。</p>
  <p>授權將送往 <strong>${escape(details.redirectHost)}</strong>。同意後，請用 Google 登入以確認身分。</p>
  <form action="/authorize" method="post">
    <input type="hidden" name="handle" value="${escape(handle)}">
    <button name="decision" value="approve">同意並登入</button>
    <button name="decision" value="deny">取消</button>
  </form>
</main>
</html>`
}

function denied(log, reason) {
  log.reason = reason
  return new Response('無法完成登入，請重新開始。', { status: 400 })
}

async function authorize(request, { OAUTH_PROVIDER: oauth, loginLog }) {
  const params = new URL(request.url).searchParams
  if (params.get('redirect_uri') !== callback || params.get('scope') !== scope ||
      params.get('code_challenge_method') !== 'S256' ||
      !/^[a-zA-Z0-9_-]{43}$/.test(params.get('code_challenge'))) return denied(loginLog, 'invalid_request')
  const auth = await oauth.parseAuthRequest(request)
  const details = await oauth.describeConsent(auth)
  const consent = await oauth.beginConsent(auth)
  consent.headers.set('Content-Type', 'text/html; charset=utf-8')
  return new Response(consentPage(details, consent.handle), { headers: consent.headers })
}

async function startGoogle(request, env) {
  const oauth = env.OAUTH_PROVIDER
  const form = await request.formData()
  const handle = form.get('handle')
  if (form.get('decision') !== 'approve') {
    const cancelled = await oauth.denyConsent(request, handle)
    env.loginLog.reason = 'access_denied'
    return new Response(null, { status: 303, headers: cancelled.headers })
  }
  const approved = await oauth.approveConsent(request, handle)
  const nonce = random()
  const verifier = random()
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { nonce, verifier },
    headers: approved.headers,
  })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: new URL('/google/callback', request.url).href,
    response_type: 'code',
    scope: 'openid email',
    prompt: 'select_account',
    state,
    nonce,
    code_challenge: encode(await hash(verifier)),
    code_challenge_method: 'S256',
  })
  headers.set('Location', url.href)
  return new Response(null, { status: 303, headers })
}

function claimsFromGoogle(token) {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Invalid ID token')
  const bytes = atob(parts[1].replaceAll('-', '+').replaceAll('_', '/'))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes, c => c.charCodeAt(0))))
}

async function finishGoogle(request, env) {
  const oauth = env.OAUTH_PROVIDER
  const { request: auth, data, headers } = await oauth.finishUpstream(request)
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  if (!code || url.searchParams.has('error') || auth.redirectUri !== callback) {
    return denied(env.loginLog, 'google_callback')
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: url.origin + '/google/callback',
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code_verifier: data.verifier,
    }),
  })
  if (!response.ok) return denied(env.loginLog, 'google_token')
  // 只解析由 Google token 端點直接透過 HTTPS 回傳的 ID token。
  const claims = claimsFromGoogle((await response.json()).id_token)
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
      claims.aud !== env.GOOGLE_CLIENT_ID || !Number.isFinite(claims.exp) ||
      claims.exp <= Date.now() / 1000 || claims.nonce !== data.nonce ||
      claims.email_verified !== true || typeof claims.email !== 'string' ||
      typeof claims.sub !== 'string' || !claims.sub) return denied(env.loginLog, 'claims')

  const allowed = env.ALLOWED_EMAILS.split(/[,\s]+/).map(email => email.toLowerCase())
  if (!claims.email || !allowed.includes(claims.email.toLowerCase())) {
    env.loginLog.reason = 'not_allowed'
    return new Response('這個帳號沒有權限', { status: 403, headers })
  }
  const { redirectTo } = await oauth.completeAuthorization({
    request: auth,
    userId: encode(await hash(claims.sub)),
    metadata: {},
    scope: [scope],
    props: {},
  })
  headers.set('Location', redirectTo)
  return new Response(null, { status: 302, headers })
}

export const login = {
  async fetch(request, env) {
    try {
      const path = new URL(request.url).pathname
      if (path === '/authorize' && request.method === 'GET') return await authorize(request, env)
      if (path === '/authorize' && request.method === 'POST') return await startGoogle(request, env)
      if (path === '/google/callback' && request.method === 'GET') return await finishGoogle(request, env)
      if (env.loginLog) env.loginLog.reason = 'invalid_method'
      return new Response(null, { status: 404 })
    } catch {
      return denied(env.loginLog, 'exception')
    }
  },
}
