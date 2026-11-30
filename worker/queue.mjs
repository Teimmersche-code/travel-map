import { cacheKey } from './query.mjs'

const spacing = 1100
const maxWait = 5000
const cacheLifetime = 30 * 24 * 60 * 60 * 1000
const dailyLimit = 1000
const headers = {
  'User-Agent': 'travel-map/0.1.0 (+https://github.com/Teimmersche-code/travel-map)',
  Referer: 'https://travel-map-ba5ce.web.app/'
}
const failure = (status, error) => ({ status, body: JSON.stringify({ error }) })
const utcDay = time => new Date(time).toISOString().slice(0, 10)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export class NominatimQueue {
  constructor(sql, { now = Date.now, wait = sleep, upstream = fetch } = {}) {
    this.sql = sql
    this.now = now
    this.wait = wait
    this.upstream = upstream
    this.pending = new Map()
    sql.exec('CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, expires INTEGER NOT NULL)')
    sql.exec('CREATE INDEX IF NOT EXISTS cache_expiry ON cache(expires)')
    sql.exec('CREATE TABLE IF NOT EXISTS quota (id INTEGER PRIMARY KEY, next_send INTEGER, day TEXT, count INTEGER)')
    sql.exec("INSERT OR IGNORE INTO quota VALUES (1, 0, '', 0)")
    this.nextSlot = this.quota().next_send
  }

  quota() {
    return this.sql.exec('SELECT next_send, day, count FROM quota WHERE id = 1').one()
  }

  async query(url) {
    const now = this.now()
    const key = cacheKey(url)
    this.sql.exec('DELETE FROM cache WHERE expires <= ?', now)
    const [hit] = this.sql.exec('SELECT body FROM cache WHERE key = ?', key)
    if (hit) return { status: 200, body: hit.body }
    if (this.pending.has(key)) return this.pending.get(key)

    const slot = Math.max(this.nextSlot, now)
    const quota = this.quota()
    if (quota.day === utcDay(slot) && quota.count >= dailyLimit) return failure(429, 'daily_limit')
    if (slot > now + maxWait) return failure(429, 'busy')
    // Reserve synchronously. Only live requests own reservations. Actual sends survive restarts.
    this.nextSlot = slot + spacing
    const result = this.dispatch(url, key, slot, now + maxWait)
    this.pending.set(key, result)
    try {
      return await result
    } finally {
      this.pending.delete(key)
    }
  }

  async dispatch(url, key, slot, deadline) {
    // A timer can wake late alongside another timer. Check the actual last dispatch after every wait.
    let due = slot
    while (due > this.now()) {
      if (due > deadline) return failure(429, 'busy')
      await this.wait(due - this.now())
      due = Math.max(slot, this.quota().next_send)
    }
    const sent = this.now()
    if (sent > deadline) return failure(429, 'busy')
    const day = utcDay(sent)
    const quota = this.quota()
    const count = quota.day === day ? quota.count : 0
    if (count >= dailyLimit) return failure(429, 'daily_limit')
    this.sql.exec('UPDATE quota SET next_send = ?, day = ?, count = ? WHERE id = 1', sent + spacing, day, count + 1)
    this.nextSlot = Math.max(this.nextSlot, sent + spacing)
    try {
      const upstream = this.upstream
      const response = await upstream(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) })
      if (response.status !== 200) {
        await response.body?.cancel()
        // Preserve e.g. a 403 for the production connectivity check.
        const status = response.status >= 400 && response.status < 500 && response.status !== 429 ? response.status : 503
        return failure(status, 'upstream')
      }
      // Block pages sometimes arrive with HTTP 200. Cache only valid Nominatim JSON.
      const data = await response.json()
      const search = new URL(url).pathname.endsWith('/search')
      if (search ? !Array.isArray(data) : (!data || typeof data !== 'object' || Array.isArray(data))) {
        return failure(503, 'upstream')
      }
      const body = JSON.stringify(data)
      this.sql.exec('INSERT OR REPLACE INTO cache VALUES (?, ?, ?)', key, body, this.now() + cacheLifetime)
      return { status: 200, body }
    } catch {
      return failure(503, 'upstream')
    }
  }
}
