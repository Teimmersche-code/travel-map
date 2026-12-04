import { useRef, useState } from 'react'
import { FirebaseError } from 'firebase/app'
import type { TripEntry } from '../trips/data'
import { saveBackup } from '../trips/download'
import { offlineHint } from '../trips/online'
import type { useAction } from '../trips/ui'
import { readPhotoManifest, type SkippedPhoto } from './archive'
import { createPhotoBackup, photoArchiveCount, purgePhotos, restorePhotoBackup } from './archive-data'

const detail = (error: unknown) => error instanceof FirebaseError
  ? (error.code === 'permission-denied' ? '權限被拒。' : '請確認網路後再試一次。')
  : error instanceof Error ? error.message : '請再試一次。'

export default function PhotoArchiveSettings({ trip, uid, online, action }: {
  trip: TripEntry; uid: string; online: boolean; action: ReturnType<typeof useAction>;
}) {
  const input = useRef<HTMLInputElement>(null)
  const [count, setCount] = useState<number>()
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof createPhotoBackup>>>()
  const [saved, setSaved] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [attemptedPurge, setAttemptedPurge] = useState(false)
  const [progress, setProgress] = useState<{ label: string; value: number; total: number }>()
  const [notice, setNotice] = useState('')
  const [skipped, setSkipped] = useState<SkippedPhoto[]>([])
  const [restoreFile, setRestoreFile] = useState<File>()
  const canPurge = trip.status === 'archived' && !trip.photosPurged
  const canRestore = trip.status === 'active' && trip.photosPurged
  function run(operation: () => Promise<void>, failure = '') {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(async () => {
      setNotice('')
      try { await operation() } finally { setProgress(undefined) }
    }, error => failure + detail(error))
  }
  const report = (label: string) => (value: number, total: number) => setProgress({ label, value, total })
  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }
  function restore(file: File) {
    run(async () => {
      setRestoreFile(undefined)
      const zip = new Uint8Array(await file.arrayBuffer())
      const manifest = readPhotoManifest(zip)
      if (manifest.tripId !== trip.id &&
        !window.confirm('這個 zip 來自「' + manifest.tripName + '」。仍要依地點 ID 還原照片嗎？地點不存在的照片會略過。')) return
      setRestoreFile(file)
      setSkipped([])
      report('正在檢查照片與 Firestore 空間')(0, 0)
      setSkipped(await restorePhotoBackup(trip.id, uid, zip, manifest, report('還原照片')))
      setRestoreFile(undefined)
      setNotice('照片還原完成。')
    }, '還原未完成。')
  }
  return <>
    {canPurge && <section><h2>照片空間</h2>
      {count === undefined ? <button {...networkProps} disabled={action.busy}
        onClick={() => run(async () => setCount(await photoArchiveCount(trip.id)))}>釋放照片空間</button>
        : <>
          <p>會先把這個行程的所有照片打包成 zip 存到手機，確認存好後再從雲端刪除。之後可用這個 zip 還原。</p>
          <p>照片 {count} 張</p>
          {attemptedPurge && <p>重新產生的 zip 只包含雲端剩下的照片，請保留兩個 zip。</p>}
          <div className="buttons">
            <button {...networkProps} disabled={action.busy} onClick={() => run(async () => {
              const result = await createPhotoBackup(trip, report('照片'))
              setBackup(result); setCount(result.versions.size); setSaved(false); setConfirmed(false)
            }, '無法產生 zip。')}>產生 zip</button>
            {backup && <button {...networkProps} disabled={action.busy}
              onClick={() => run(async () => {
                try { await saveBackup(backup.file); setSaved(true) }
                catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) throw error }
              }, '無法儲存 zip。')}>儲存 zip</button>}
          </div>
          {saved && <label><span><input type="checkbox" checked={confirmed} disabled={action.busy}
            onChange={event => setConfirmed(event.target.checked)} /> 我已確認 zip 已存好</span></label>}
          {saved && backup && <button className={online ? 'danger' : 'needs-network'}
            aria-disabled={!online || !confirmed} disabled={action.busy || (online && !confirmed)} onClick={() => run(async () => {
              setAttemptedPurge(true)
              await purgePhotos(trip.id, backup, report('刪除照片'))
              setBackup(undefined); setCount(undefined); setSaved(false); setConfirmed(false); setAttemptedPurge(false)
              setNotice('已釋放照片空間。')
            }, '刪除照片未完成。保留已存好的 zip，連網後可繼續。')}>刪除照片</button>}
        </>}
    </section>}
    {trip.status === 'archived' && trip.photosPurged && <p>還原照片前需先取消封存</p>}
    {canRestore && <section><h2>照片空間</h2>
      <input hidden ref={input} type="file" accept=".zip,application/zip" onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) restore(file)
      }} />
      <div className="buttons">
        <button {...networkProps} disabled={action.busy} onClick={() => {
          if (!online) action.setError(offlineHint)
          else input.current?.click()
        }}>從 zip 還原照片</button>
        {restoreFile && <button {...networkProps} disabled={action.busy} onClick={() => restore(restoreFile)}>繼續還原</button>}
      </div>
    </section>}
    {progress && <p role="status">{progress.label}{progress.total > 0 && ` ${progress.value}/${progress.total}`}
      {' '}<progress max={progress.total || undefined} value={progress.total ? progress.value : undefined} /></p>}
    {notice && <p role="status">{notice}</p>}
    {skipped.length > 0 && <section><h2>略過 {skipped.length} 張照片</h2>
      <ul>{skipped.map(({ entry, reason }) => <li key={entry.file}>{entry.placeName} · {entry.file} · {reason}</li>)}</ul>
    </section>}
  </>
}
