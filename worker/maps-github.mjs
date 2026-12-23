const repository = 'https://api.github.com/repos/Teimmersche-code/travel-map-tiles'
const workflow = '/actions/workflows/maps.yml'
const userAgent = 'GuideMap (+https://github.com/Teimmersche-code/travel-map)'

export class MapsGithubError extends Error {
  constructor(code, uncertain = false, timeout = false) {
    super(code)
    this.code = code
    this.uncertain = uncertain
    this.timeout = timeout
  }
}

export function githubRunId(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export class MapsGithub {
  constructor(token, upstream = fetch) {
    this.upstream = upstream
    this.headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2026-03-10',
      'User-Agent': userAgent,
    }
  }

  async request(path, { allowLogRedirect = false, allowMissing = false, ...options } = {}) {
    let response
    const upstream = this.upstream
    try {
      response = await upstream(repository + path, {
        ...options, redirect: 'manual', signal: AbortSignal.timeout(8000),
        headers: { ...this.headers, ...options.headers },
      })
    } catch (error) {
      const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      throw new MapsGithubError('github_unavailable', options.method === 'POST', timeout)
    }
    const status = response.status
    if (response.ok || (allowLogRedirect && status === 302) || (allowMissing && status === 404)) return response
    let rateLimited = status === 429 || response.headers.get('X-RateLimit-Remaining') === '0' ||
      response.headers.has('Retry-After')
    if (status === 403 && !rateLimited) {
      const error = await response.json().catch(() => null)
      rateLimited = /rate limit/i.test(typeof error?.message === 'string' ? error.message : '')
    } else {
      await response.body?.cancel().catch(() => {})
    }
    if (status === 401 || status === 404 || (!rateLimited && status === 403)) {
      throw new MapsGithubError('token_invalid')
    }
    throw new MapsGithubError('github_unavailable', status >= 500 && options.method === 'POST')
  }

  async json(path, options) {
    const response = await this.request(path, options)
    if (response.status === 404) {
      await response.body?.cancel().catch(() => {})
      return undefined
    }
    try {
      return await response.json()
    } catch {
      throw new MapsGithubError('github_unavailable')
    }
  }

  async dispatch(id, request) {
    const response = await this.request(`${workflow}/dispatches`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { id, request: JSON.stringify(request) } }),
    })
    if (response.status === 200) {
      const data = await response.json().catch(() => null)
      return githubRunId(data?.workflow_run_id)
    }
    await response.body?.cancel().catch(() => {})
    return null
  }

  async workflowRuns(page) {
    const data = await this.json(`${workflow}/runs?per_page=100&page=${page}`)
    if (!Number.isSafeInteger(data?.total_count) || !Array.isArray(data.workflow_runs) ||
        !data.workflow_runs.every(run => githubRunId(run?.id) && typeof run.status === 'string')) {
      throw new MapsGithubError('github_unavailable')
    }
    return data
  }

  async activeRun() {
    // Avoid separate status filters: a run could switch statuses between those responses.
    for (let page = 1; ; page++) {
      const data = await this.workflowRuns(page)
      const active = data.workflow_runs.find(run => run.status !== 'completed')
      if (active) return active
      if (data.workflow_runs.length < 100 || data.total_count <= page * 100) return null
    }
  }

  async findRun(job) {
    const start = new Date(Date.parse(job.requestedAt) - 60_000).toISOString()
    for (let page = 1; page <= 10; page++) {
      const query = new URLSearchParams({ event: 'workflow_dispatch', created: `>=${start}`, per_page: '100', page: String(page) })
      const data = await this.json(`${workflow}/runs?${query}`)
      if (!Array.isArray(data?.workflow_runs)) throw new MapsGithubError('github_unavailable')
      const match = data.workflow_runs.find(run => run.display_title === `maps ${job.id}` && githubRunId(run.id))
      if (match) return match
      if (data.workflow_runs.length < 100 || data.total_count <= page * 100) return null
    }
    throw new MapsGithubError('github_unavailable')
  }

  async run(runId) {
    const data = await this.json(`/actions/runs/${runId}`, { allowMissing: true })
    if (data === undefined) return null
    if (data?.id !== runId || typeof data.status !== 'string') throw new MapsGithubError('github_unavailable')
    return data
  }

  async jobs(runId) {
    const data = await this.json(`/actions/runs/${runId}/jobs`, { allowMissing: true })
    if (data === undefined) return null
    if (!Array.isArray(data?.jobs)) throw new MapsGithubError('github_unavailable')
    return data.jobs
  }

  async jobLog(jobId) {
    const response = await this.request(`/actions/jobs/${jobId}/logs`, {
      allowLogRedirect: true, allowMissing: true,
    })
    if (response.ok) return response.text()
    const location = response.headers.get('Location')
    await response.body?.cancel().catch(() => {})
    if (response.status === 404) return ''
    try {
      const target = new URL(location)
      if (target.protocol !== 'https:' || target.username || target.password) throw new Error('Invalid log URL')
      const upstream = this.upstream
      const log = await upstream(target.href, { redirect: 'manual', signal: AbortSignal.timeout(8000) })
      if (!log.ok) throw new Error('Log unavailable')
      return await log.text()
    } catch {
      throw new MapsGithubError('github_unavailable')
    }
  }
}
