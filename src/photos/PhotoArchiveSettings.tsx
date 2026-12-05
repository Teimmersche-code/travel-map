import { useEffect, useRef, useState } from 'react'
import { FirebaseError } from 'firebase/app'
import type { TripEntry } from '../trips/data'
import { saveBackup } from '../trips/download'
import { offlineHint } from '../trips/online'
import type { useAction } from '../trips/ui'
import { readPhotoArchives } from './archive'
import { createPhotoBackup, finishPhotoRestore, photoArchiveCount, purgePhotos, restorePhotoBackup } from './archive-data'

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
  const [progress, setProgress] = useState<{ label: string; value: number; total: number }>()
  const [notice, setNotice] = useState('')
  const [restoreResult, setRestoreResult] = useState<Awaited<ReturnType<typeof restorePhotoBackup>>>()
  const [restoreFiles, setRestoreFiles] = useState<File[]>()
  const canPurge = trip.status === 'archived' && !trip.photosPurged
  const canRestore = trip.status === 'active' && trip.photosPurged
  useEffect(() => {
    if (!trip.photosPurged) {
      setRestoreResult(undefined)
      setRestoreFiles(undefined)
    }
  }, [trip.photosPurged])

  function run(operation: () => Promise<void>, failure = '') {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(async () => {
      setNotice('')
      try { await operation() } finally { setProgress(undefined) }
    }, error => failure + detail(error))
  }
  const report = (label: string) => (value: number, total: number) => setProgress({ label, value, total })
  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }
  function chooseArchives() {
    if (!online || !navigator.onLine) action.setError(offlineHint)
    else input.current?.click()
  }
  function restore(files: File[], confirmedTrips = false) {
    run(async () => {
      report('正在檢查照片 zip')(0, 0)
      const archives = await readPhotoArchives(files)
      const otherTrips = [...new Set(archives.filter(archive => archive.manifest.tripId !== trip.id)
        .map(archive => archive.manifest.tripName))].sort()
      if (!confirmedTrips && otherTrips.length &&
        !window.confirm('這些 zip 來自其他行程：' + otherTrips.map(name => '「' + name + '」').join('、')
          + '。仍要依地點 ID 還原照片嗎？地點不存在的照片會略過。')) return
      setRestoreFiles(files)
      setRestoreResult(undefined)
      report('正在檢查照片與 Firestore 空間')(0, 0)
      setRestoreResult(await restorePhotoBackup(trip.id, uid, archives, report('還原照片')))
      setRestoreFiles(undefined)
    }, '還原未完成。')
  }
  return <>
    {canPurge && <section><h2>照片空間</h2>
      {count === undefined ? <button {...networkProps} disabled={action.busy}
        onClick={() => run(async () => setCount(await photoArchiveCount(trip.id)))}>釋放照片空間</button>
        : <>
          <p>會先把這個行程的所有照片打包成 zip 存到手機，確認存好後再從雲端刪除。之後可用這個 zip 還原。</p>
          <p>照片 {count} 張</p>
          <p>重新產生的 zip 只包含雲端剩下的照片。請保留所有 zip，還原時全部選取即可。</p>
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
          {saved && backup && <><button className={online ? 'danger' : 'needs-network'} aria-describedby="photo-purge-hint"
            aria-disabled={!online || !confirmed} disabled={action.busy || (online && !confirmed)} onClick={() => run(async () => {
              await purgePhotos(trip.id, backup, report('刪除照片'))
              setBackup(undefined); setCount(undefined); setSaved(false); setConfirmed(false)
              setNotice('已釋放照片空間。')
            }, '刪除照片未完成。保留已存好的 zip，連網後可繼續。')}>刪除照片</button>
            <p id="photo-purge-hint">請在網路穩定時進行，刪除完成前不要離開 App。</p></>}
        </>}
    </section>}
    {trip.status === 'archived' && trip.photosPurged && <p>還原照片前需先取消封存</p>}
    {canRestore && <section><h2>照片空間</h2>
      <input hidden ref={input} type="file" multiple accept=".zip,application/zip" onChange={event => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        if (files.length) restore(files)
      }} />
      <div className="buttons">
        <button {...networkProps} disabled={action.busy} onClick={chooseArchives}>從 zip 還原照片</button>
        {restoreFiles && <button {...networkProps} disabled={action.busy} onClick={() => restore(restoreFiles, true)}>繼續還原</button>}
      </div>
      {restoreResult && <>
        <p role="status">已還原 {restoreResult.restored} 張照片</p>
        <p>還有其他照片 zip 要還原嗎？</p>
        <div className="buttons">
          <button {...networkProps} disabled={action.busy} onClick={chooseArchives}>再選 zip</button>
          <button {...networkProps} disabled={action.busy} onClick={() => run(async () => {
            await finishPhotoRestore(trip.id, uid)
            setNotice('照片還原完成。')
          }, '無法完成還原。')}>完成還原</button>
        </div>
      </>}
    </section>}
    {progress && <p role="status">{progress.label}{progress.total > 0 && ` ${progress.value}/${progress.total}`}
      {' '}<progress max={progress.total || undefined} value={progress.total ? progress.value : undefined} /></p>}
    {notice && <p role="status">{notice}</p>}
    {!!restoreResult?.skipped.length && <section><h2>略過 {restoreResult.skipped.length} 張照片</h2>
      <ul>{restoreResult.skipped.map(({ entry, reason }, index) =>
        <li key={entry.file + '/' + index}>{entry.placeName} · {entry.file} · {reason}</li>)}</ul>
    </section>}
  </>
}
