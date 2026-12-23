import { MapsGithub, MapsGithubError, githubRunId } from './maps-github.mjs'

const storageKey = 'maps-job'
const lookupWindowMs = 120_000
const stepNames = ['Prepare', 'Download map data', 'Build maps', 'Save maps', 'Publish map site']
const stepKeys = ['prepare', 'download', 'build', 'save', 'publish']
const stepAt = index => ({ key: stepKeys[index], index: index + 1, count: stepKeys.length })
const isActive = job => job?.state === 'running' || job?.state === 'queued'
const runState = run => run.status === 'in_progress' ? 'running' : 'queued'
const result = (status, body) => ({ status, body })
const unavailable = (error = 'github_unavailable') => result(503, { error })
const busy = (job, state = job.state) => result(409, { error: 'busy', job, state })

function newJob(request, id, now) {
  return {
    id, kind: request.kind,
    maps: request.kind === 'build'
      ? request.maps.map(({ name, label, bbox }) => ({ name, label, bbox }))
      : request.names.map(name => ({ name, label: name })),
    state: 'queued', requestedAt: new Date(now).toISOString(), finishedAt: null,
    step: stepAt(0), error: null,
  }
}

function executed(step) {
  return step.conclusion !== 'skipped' && (step.status === 'in_progress' ||
    (step.status === 'completed' && !!step.conclusion))
}

function progress(steps, previous) {
  const indexes = steps.filter(executed).map(step => stepNames.indexOf(step.name))
  const latest = Math.max(-1, ...indexes)
  return latest >= 0 ? stepAt(latest) : previous
}

function logError(log, job) {
  for (const line of log.split(/\r?\n/).reverse()) {
    const match = line.match(/(?:^|\s)MAPS_RESULT (\{[^\r\n]+\})\s*$/)
    if (!match) continue
    let data
    try {
      data = JSON.parse(match[1])
    } catch {
      continue
    }
    if (data.error === 'failed' || data.error === 'invalid_request') return { code: 'failed' }
    if (!job.maps.some(map => map.name === data.name)) continue
    if (data.error === 'name_conflict') return { code: 'name_conflict', name: data.name }
    if (data.error === 'too_large' && Number.isSafeInteger(data.sizeBytes) && data.sizeBytes > 0) {
      return { code: 'too_large', name: data.name, sizeBytes: data.sizeBytes }
    }
  }
  return { code: 'failed' }
}

function utcTime(value, fallback) {
  const millis = Date.parse(value)
  return new Date(Number.isFinite(millis) ? millis : fallback)
}

function quotaEvidence(run, jobs) {
  return {
    run: { id: run.id, status: run.status, conclusion: run.conclusion, updated_at: run.updated_at },
    jobs: jobs.map(({ id, status, conclusion, started_at, completed_at, steps }) =>
      ({ id, status, conclusion, started_at, completed_at, steps })),
  }
}

export class MapsCoordinator {
  constructor(storage, token, { upstream = fetch, now = Date.now, uuid = () => crypto.randomUUID() } = {}) {
    this.storage = storage
    this.github = token ? new MapsGithub(token, upstream) : null
    this.now = now
    this.uuid = uuid
    this.tail = Promise.resolve()
  }

  serialize(operation) {
    const next = this.tail.then(operation)
    this.tail = next.catch(() => {})
    return next.catch(error => unavailable(error instanceof MapsGithubError ? error.code : undefined))
  }

  async store(record) {
    await this.storage.put(storageKey, record)
  }

  async load() {
    const record = await this.storage.get(storageKey) ?? { latest: null, pending: null }
    // A preflight interrupted by a restart had not attempted the dispatch.
    if (record.pending?.phase === 'checking') {
      record.pending = null
      await this.store(record)
    }
    // The dispatch may have reached GitHub before the previous instance went away.
    if (record.pending?.phase === 'dispatching') {
      record.latest = { job: record.pending.job, runId: null, deadline: record.pending.deadline }
      record.pending = null
      await this.store(record)
    }
    return record
  }

  start(request) {
    return this.serialize(async () => {
      if (!this.github) return unavailable('not_configured')
      const record = await this.load()
      const previous = await this.status(record)
      if (isActive(previous)) return busy(previous)

      const now = this.now()
      const job = newJob(request, this.uuid(), now)
      record.pending = { phase: 'checking', job }
      await this.store(record)
      let existing
      try {
        existing = await this.github.activeRun()
      } catch (error) {
        record.pending = null
        await this.store(record)
        throw error
      }
      if (existing) {
        record.pending = null
        await this.store(record)
        return busy(null, runState(existing))
      }

      record.pending.phase = 'dispatching'
      record.pending.deadline = this.now() + lookupWindowMs
      await this.store(record)
      let runId
      let dispatchError
      try {
        runId = await this.github.dispatch(job.id, request)
      } catch (error) {
        if (!error.uncertain) {
          record.pending = null
          await this.store(record)
          throw error
        }
        // A transport failure can happen after GitHub accepts the dispatch. Reconcile by UUID only.
        runId = null
        dispatchError = error
      }
      record.latest = { job, runId, deadline: record.pending.deadline }
      record.pending = null
      await this.store(record)
      if (dispatchError && !dispatchError.timeout) throw dispatchError
      return result(202, job)
    })
  }

  recent() {
    return this.serialize(async () => {
      if (!this.github) return unavailable('not_configured')
      const record = await this.load()
      const wasActive = isActive(record.latest?.job)
      const job = await this.status(record)
      if (!wasActive) {
        const other = await this.github.activeRun()
        if (other) return result(200, { job: null, state: runState(other) })
      }
      return result(200, { job, state: job?.state ?? null })
    })
  }

  async finishMissingRun(record, verifyAccess) {
    const { job, deadline } = record.latest
    const now = this.now()
    if (now < deadline) return job
    // A private run's 404 can also mean that the token lost access to its repository.
    if (verifyAccess) await this.github.workflowRuns(1)
    job.state = 'failed'
    job.error = { code: 'failed' }
    job.finishedAt = new Date(now).toISOString()
    await this.store(record)
    return job
  }

  async status(record) {
    const entry = record.latest
    const job = entry?.job ?? null
    if (!isActive(job)) return job
    const run = entry.runId ? await this.github.run(entry.runId) : await this.github.findRun(job)
    if (!run) return this.finishMissingRun(record, !!entry.runId)
    if (run.status !== 'completed' && runState(run) === 'queued') {
      if (!entry.runId || job.state !== 'queued') {
        entry.runId = run.id
        job.state = 'queued'
        await this.store(record)
      }
      return job
    }

    const jobs = await this.github.jobs(run.id)
    if (!jobs) return this.finishMissingRun(record, true)
    entry.runId = run.id
    const steps = jobs.flatMap(item => Array.isArray(item.steps) ? item.steps : [])
    job.step = progress(steps, job.step)
    if (run.status !== 'completed') {
      job.state = 'running'
    } else {
      const finished = utcTime(run.updated_at, this.now())
      job.finishedAt = finished.toISOString()
      job.state = run.conclusion === 'success' ? 'succeeded' : 'failed'
      if (job.state === 'succeeded') {
        job.step = stepAt(stepKeys.length - 1)
      } else if (run.conclusion === 'failure' && !steps.some(executed)) {
        // GitHub does not document the API shape when minutes run out. This is a heuristic.
        const resets = Date.UTC(finished.getUTCFullYear(), finished.getUTCMonth() + 1, 1)
        job.error = { code: 'minutes_exhausted', resetsAt: new Date(resets).toISOString() }
        record.quotaEvidence = quotaEvidence(run, jobs)
      } else {
        const failedJob = jobs.find(item => item.conclusion === 'failure' && githubRunId(item.id))
        let log = ''
        if (failedJob) {
          try {
            log = await this.github.jobLog(failedJob.id)
          } catch (error) {
            if (error.code === 'token_invalid') throw error
            // Save the generic outcome if the log has expired or cannot be downloaded.
          }
        }
        job.error = logError(log, job)
      }
    }
    await this.store(record)
    return job
  }
}
