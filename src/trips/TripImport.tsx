import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import { useRef, useState } from 'react'
import { deleteTrip } from './data'
import { offlineHint } from './online'
import type { prepareTripImport } from './trip-transfer'
import { useAction } from './ui'

type Job = Awaited<ReturnType<typeof prepareTripImport>>

function reason(error: unknown) {
  if (error instanceof FirebaseError) return error.code === 'permission-denied' ? '權限被拒。' : '請確認網路後重試。'
  return error instanceof Error ? error.message : '請重試。'
}

export function TripImport({ user, online }: { user: User; online: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const action = useAction()
  const [job, setJob] = useState<Job>()
  const [completed, setCompleted] = useState(false)
  const [progress, setProgress] = useState<{ value: number; total: number }>()
  const [deleted, setDeleted] = useState<number>()
  const [notice, setNotice] = useState('')
  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }

  async function resume(next: Job) {
    setNotice('')
    setProgress({ value: 0, total: 0 })
    try {
      await next.resume((value, total) => setProgress({ value, total }))
      setCompleted(true)
    } finally { setProgress(undefined) }
  }
  function start(file: File) {
    let prepared = false
    void action.run(async () => {
      setNotice('')
      const { prepareTripImport } = await import('./trip-transfer')
      const next = await prepareTripImport(user, file)
      setJob(next)
      setCompleted(false)
      prepared = true
      await resume(next)
    }, error => (prepared ? '匯入未完成。' : '無法匯入行程。') + reason(error))
  }
  function continueImport(next: Job) {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(() => resume(next), error => '匯入未完成。' + reason(error))
  }
  function remove(next: Job) {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    if (!window.confirm('確定永久刪除未完成的行程及其資料？')) return
    void action.run(async () => {
      setDeleted(0)
      try {
        await deleteTrip(next.ref.id, setDeleted)
        setJob(undefined)
        setNotice('已刪除未完成的行程。')
      } finally { setDeleted(undefined) }
    }, error => '刪除未完成。' + reason(error))
  }

  return <>
    <input ref={input} hidden type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) start(file)
    }} />
    <button {...networkProps} disabled={action.busy || !!job && !completed} onClick={() => {
      if (!online || !navigator.onLine) action.setError(offlineHint)
      else input.current?.click()
    }}>匯入行程</button>
    {progress && <p role="status">正在匯入行程{progress.total > 0 && ` · ${progress.value}/${progress.total}`}
      {' '}<progress max={progress.total || undefined} value={progress.total ? progress.value : undefined} /></p>}
    {job && !completed && !action.busy && <div className="buttons">
      <button {...networkProps} onClick={() => continueImport(job)}>繼續匯入</button>
      {job.hasTrip() ? <button {...networkProps} onClick={() => remove(job)}>刪除未完成的行程</button>
        : <button onClick={() => { setJob(undefined); action.setError('') }}>取消匯入</button>}
    </div>}
    {deleted !== undefined && <p role="status">正在刪除未完成的行程，已刪除 {deleted} 筆資料…</p>}
    {job && completed && <><p role="status">行程已匯入。<a href={'/trips/' + job.ref.id}>開啟新行程</a></p>
      {!!job.movedPlaces.length && <section><h2>已移到候選清單的地點</h2>
        <ul>{job.movedPlaces.map((name, index) => <li key={index}>{name}</li>)}</ul></section>}
    </>}
    {notice && <p role="status">{notice}</p>}
    {action.error && <p role="alert">{action.error}</p>}
  </>
}
