import type { AppCheckToken } from 'firebase/app-check'

type EnterpriseRecaptcha = {
  ready: (callback: () => void) => void
  execute: (siteKey: string, options: { action: string }) => Promise<string>
}

export class AppCheckTimeout extends Error {
  readonly code = 'appCheck/timeout'
}

export async function withAppCheckDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>, milliseconds: number, onTimeout?: () => void,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort(new AppCheckTimeout('App Check timed out'))
    onTimeout?.()
  }, milliseconds)
  const deadline = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
  })
  try {
    return await Promise.race([deadline, work(controller.signal)])
  } finally {
    clearTimeout(timer)
  }
}

function loadRecaptcha(siteKey: string, signal: AbortSignal): Promise<EnterpriseRecaptcha> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://www.google.com/recaptcha/enterprise.js?render=' + encodeURIComponent(siteKey)

    function cleanup() {
      script.onload = null
      script.onerror = null
      signal.removeEventListener('abort', abort)
    }
    function fail(error: unknown) {
      cleanup()
      script.remove()
      reject(error)
    }
    function abort() { fail(signal.reason) }
    function scriptFailed() {
      fail(Object.assign(new Error('reCAPTCHA script failed to load'), { code: 'appCheck/recaptcha-script' }))
    }

    script.onerror = scriptFailed
    script.onload = () => {
      const api = (window as Window & { grecaptcha?: { enterprise?: EnterpriseRecaptcha } }).grecaptcha?.enterprise
      if (typeof api?.ready !== 'function' || typeof api.execute !== 'function') {
        scriptFailed()
        return
      }
      try {
        api.ready(() => {
          if (signal.aborted) return
          cleanup()
          resolve(api)
        })
      } catch {
        scriptFailed()
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    document.head.appendChild(script)
  })
}

export function createAppCheckExchange(
  { projectId, appId, apiKey }: { projectId: string; appId: string; apiKey: string },
  siteKey: string,
  recordEvent: (message: string) => void,
): () => Promise<AppCheckToken> {
  const endpoint = `https://content-firebaseappcheck.googleapis.com/v1/projects/${projectId}/apps/${appId}:exchangeRecaptchaEnterpriseToken?key=${apiKey}`
  let recaptcha: EnterpriseRecaptcha | undefined
  let recovering = false
  return async () => {
    if (!navigator.onLine) {
      throw Object.assign(new Error('Cannot exchange App Check token offline'), { code: 'appCheck/offline' })
    }
    try {
      // Firebase deduplicates exchanges at the provider boundary. Reject here
      // so the next getToken() can start a fresh exchange after a timeout.
      const result = await withAppCheckDeadline(async signal => {
        if (!recaptcha) {
          const api = await loadRecaptcha(siteKey, signal).catch(error => {
            recovering = true
            recordEvent('reCAPTCHA 指令碼載入失敗')
            throw error
          })
          signal.throwIfAborted()
          recaptcha = api
        }
        const recaptchaEnterpriseToken = await recaptcha.execute(siteKey, { action: 'fire_app_check' })
        signal.throwIfAborted()
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recaptchaEnterpriseToken }),
          signal,
        })
        if (!response.ok) {
          throw Object.assign(new Error('App Check token exchange rejected'), { code: `appCheck/http-${response.status}` })
        }
        const { token, ttl } = await response.json()
        const seconds = typeof ttl === 'string' && /^\d+(\.\d{1,9})?s$/.test(ttl) ? Number(ttl.slice(0, -1)) : 0
        if (typeof token !== 'string' || !token || !Number.isFinite(seconds) || seconds <= 0) {
          throw Object.assign(new Error('Invalid App Check token response'), { code: 'appCheck/invalid-response' })
        }
        return { token, expireTimeMillis: Date.now() + seconds * 1000 }
      }, 15_000)
      if (recovering) {
        recovering = false
        recordEvent('App Check 憑證換發已復原')
      }
      return result
    } catch (error) {
      if (error instanceof AppCheckTimeout) {
        recovering = true
        recordEvent('App Check 換發憑證逾時')
      }
      throw error
    }
  }
}
