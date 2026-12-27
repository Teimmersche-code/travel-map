import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { beginOperation } from '../app-update'
import { deleteTrip } from './data'
import { offlineHint } from './online'
import type { prepareTripImport } from './trip-transfer'
import { ServerWait, useAction } from './ui'
import { ActionButton, BottomSheet, FinePrint, GroupCard, WarningLine } from '../ui/controls'
import { formatDateRange } from '../ui/date-label'
import { useFormDismiss } from '../ui/form-dismiss'
import { countryName } from './countries'
import { defaultImportName, tripNameLimit } from './import-name'

type Job = Awaited<ReturnType<typeof prepareTripImport>>

function reason(error: unknown) {
  if (error instanceof FirebaseError) return error.code === 'permission-denied' ? '權限被拒。' : '請確認網路後重試。'
  return error instanceof Error ? error.message : '請重試。'
}

export function TripImport({ user, online, profile, children }: {
  user: User; online: boolean; profile: { name: string; chosen?: string }; children: (pick: () => void, busy: boolean, feedback?: ReactNode) => ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const action = useAction()
  const [job, setJob] = useState<Job>()
  const [name, setName] = useState('')
  const [confirming, setConfirming] = useState(false)
  const dismiss = useFormDismiss(confirming ? name : '', confirming && job ? defaultImportName(job.summary.name) : '')
  const [completed, setCompleted] = useState(false)
  const [progress, setProgress] = useState<{ value: number; total: number }>()
  const [deleted, setDeleted] = useState<number>()
  const [notice, setNotice] = useState('')
  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }

  // Hold the update across the gaps between file parsing, confirmation and retries.
  const finishImport = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    if (job && (!completed || job.movedPlaces.length)) return
    finishImport.current?.()
    finishImport.current = null
  }, [job, completed])
  useLayoutEffect(() => () => finishImport.current?.(), [])

  async function resume(next: Job) {
    setNotice('')
    setProgress({ value: 0, total: 0 })
    try {
      await next.resume(name.trim(), (value, total) => {
        action.signal.throwIfAborted()
        setProgress({ value, total })
      })
      if (!action.signal.aborted) setCompleted(true)
    } finally { if (!action.signal.aborted) setProgress(undefined) }
  }
  function start(file: File) {
    void action.run(async () => {
      setNotice('')
      const { prepareTripImport } = await import('./trip-transfer')
      action.signal.throwIfAborted()
      const next = await prepareTripImport(user, file, profile)
      if (action.signal.aborted) return
      finishImport.current ??= beginOperation()
      setJob(next)
      setName(defaultImportName(next.summary.name))
      setCompleted(false)
      setConfirming(true)
    }, error => '無法匯入行程。' + reason(error))
  }
  function continueImport(next: Job) {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(() => resume(next), error => '匯入未完成。' + reason(error), 'submit')
  }
  function remove(next: Job) {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    if (!window.confirm('確定永久刪除未完成的行程及其資料？')) return
    void action.run(async () => {
      setDeleted(0)
      try {
        await deleteTrip(next.ref.id, count => { if (!action.signal.aborted) setDeleted(count) })
        if (action.signal.aborted) return
        setJob(undefined)
        setNotice('已刪除未完成的行程。')
      } finally { if (!action.signal.aborted) setDeleted(undefined) }
    }, error => '刪除未完成。' + reason(error), 'delete')
  }

  const feedback = (progress || deleted !== undefined || action.busy || notice || action.error || job && !confirming)
    ? <div className="trip-import-feedback">
      {progress && <p role="status">正在匯入行程{progress.total > 0 && ` · ${progress.value}/${progress.total}`}
        {' '}<progress max={progress.total || undefined} value={progress.total ? progress.value : undefined} /></p>}
      {job && !confirming && !completed && !action.busy && <div className="buttons">
        <button {...networkProps} onClick={() => continueImport(job)}>繼續匯入</button>
        {job.hasTrip() ? <button {...networkProps} onClick={() => remove(job)}>刪除未完成的行程</button>
          : <button onClick={() => { setJob(undefined); action.setError('') }}>取消匯入</button>}
      </div>}
      {deleted !== undefined && <p role="status">正在刪除未完成的行程，已刪除 {deleted} 筆資料…</p>}
      <ServerWait action={action} />
      <ServerWait action={action} target="delete" />
      {notice && <p role="status">{notice}</p>}
      {action.error && <WarningLine>{action.error}</WarningLine>}
      {job && completed && <div className="trip-import-success">
        <p role="status">行程已匯入。<a href={'/trips/' + job.ref.id}>開啟新行程</a></p>
        {!!job.movedPlaces.length && <section><h2>已移到候選的地點</h2>
          <ul>{job.movedPlaces.map((name, index) => <li key={index}>{name}</li>)}</ul></section>}
      </div>}
    </div> : undefined
  return <>
    {children(() => {
      if (!online || !navigator.onLine) action.setError(offlineHint)
      else input.current?.click()
    }, action.busy || !!job && !completed, feedback)}
    <input ref={input} hidden type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) start(file)
    }} />
    {job && confirming && <BottomSheet title="匯入行程" close={() => dismiss.request(() => { setConfirming(false); setJob(undefined) })}>
      <form className="sheet-form" onSubmit={event => { event.preventDefault(); if (name.trim() && online) {
        setConfirming(false); continueImport(job)
      } }}>
        <strong>{job.summary.name}</strong>
        {(job.summary.startDate || job.summary.endDate) && <small>{formatDateRange(job.summary.startDate, job.summary.endDate)}</small>}
        {job.summary.countries.length > 0 && <small>{job.summary.countries.map(code => countryName(code)).join('、')}</small>}
        <small>{job.summary.days} 天 · {job.summary.places} 個地點 · {job.summary.legs} 條連線</small>
        <GroupCard rows><label className="ui-field-row"><input aria-label="匯入後的行程名稱" placeholder="匯入後的行程名稱"
          required maxLength={tripNameLimit} value={name} onChange={event => setName(event.target.value)} /></label></GroupCard>
        {!name.trim() && <WarningLine>請輸入行程名稱。</WarningLine>}
        <FinePrint>不含成員與照片</FinePrint>
        <ActionButton variant="primary" type="submit" disabled={!name.trim() || !online || action.busy}>匯入{!online && <small>需要網路</small>}</ActionButton>
      </form>
    </BottomSheet>}
    {dismiss.confirmation}
  </>
}
