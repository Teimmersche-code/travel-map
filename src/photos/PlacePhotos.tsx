import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { isDatabaseClosingError } from '../navigation'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { ServerWait, useAction } from '../trips/ui'
import { addPhotos, changePhotoCaption, photoDownloadReporter, photosRef, removePhoto, reorderPhotos,
  watchCachedPhotos, watchPhotoUpdates, type PhotoEntry } from './data'
import { photoLimit, processPhoto, type ProcessedPhoto } from './process'
import { ActionButton, Icon, MoreMenu, TopBar } from '../ui/controls'

function PhotoImage({ photo, alt }: { photo: PhotoEntry; alt: string }) {
  const [url, setUrl] = useState<string>()
  const data = photo.data
  useEffect(() => {
    const blobUrl = URL.createObjectURL(new Blob([data.toUint8Array().slice()], { type: 'image/jpeg' }))
    setUrl(blobUrl)
    return () => URL.revokeObjectURL(blobUrl)
  }, [data])
  return url && <img src={url} alt={alt} width={photo.width} height={photo.height} draggable={false} />
}

function Caption({ photo, save }: { photo: PhotoEntry; save: (caption: string) => void }) {
  const [draft, setDraft] = useState<string>()
  return <label>照片說明
    <textarea maxLength={500} rows={2} value={draft ?? photo.caption} onChange={event => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== undefined && draft !== photo.caption) save(draft)
        setDraft(undefined)
      }} />
  </label>
}

function PhotoViewer({ photos, index, place, editable, online, select, close, caption, move, remove, removing, message }: {
  photos: PhotoEntry[]; index: number; place: string; editable: boolean; online: boolean; select: (id: string) => void; close: () => void;
  caption: (photo: PhotoEntry, value: string) => void; move: (from: number, to: number) => void;
  remove: (photo: PhotoEntry) => void; removing: boolean; message: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pointer = useRef<{ id: number; x: number; y: number }>(null)
  const photo = photos[index]
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [])

  function step(offset: number) {
    const next = photos[index + offset]
    if (!next) return
    if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur()
    select(next.id)
  }
  function key(event: KeyboardEvent) {
    if (event.target instanceof HTMLTextAreaElement) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    }
  }
  return <dialog className="photo-viewer" ref={dialog} aria-label="照片全螢幕檢視" onClose={close} onKeyDown={key}>
    <div className="photo-viewer-layout">
      <TopBar className="photo-viewer-header" title={<h2>{place}</h2>} subtitle={<span aria-live="polite">第 {index + 1} 張 / 共 {photos.length} 張</span>}
        leading={<ActionButton variant="icon" aria-label="關閉照片" onClick={() => dialog.current?.close()}><Icon name="close" /></ActionButton>}
        actions={editable && <MoreMenu label="照片操作">
          <button disabled={index === 0} onClick={() => move(index, index - 1)}>往前移</button>
          <button disabled={index === photos.length - 1} onClick={() => move(index, index + 1)}>往後移</button>
          <button className={'danger' + (!online ? ' needs-network' : '')} aria-disabled={!online}
            disabled={removing} onClick={() => remove(photo)}>刪除照片{!online && <small>需要網路</small>}</button>
        </MoreMenu>} />
      <div className="photo-viewer-image"
        onPointerDown={event => {
          if (event.pointerType === 'mouse' || !event.isPrimary) return
          pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }} onPointerCancel={() => { pointer.current = null }} onPointerUp={event => {
          const start = pointer.current
          pointer.current = null
          if (!start || start.id !== event.pointerId) return
          const x = event.clientX - start.x
          if (Math.abs(x) >= 40 && Math.abs(x) > Math.abs(event.clientY - start.y)) step(x < 0 ? 1 : -1)
        }}><PhotoImage photo={photo} alt={photo.caption || `照片 ${index + 1}`} />
        <ActionButton variant="icon" className="photo-step previous" aria-label="上一張" disabled={index === 0} onClick={() => step(-1)}><Icon name="back" /></ActionButton>
        <ActionButton variant="icon" className="photo-step next" aria-label="下一張" disabled={index === photos.length - 1} onClick={() => step(1)}><Icon name="back" /></ActionButton>
      </div>
      <footer className="photo-viewer-footer">
        <div className="photo-dots" aria-hidden="true">{photos.map((item, i) => <span key={item.id} data-current={i === index} />)}</div>
        {editable ? <Caption key={photo.id} photo={photo} save={value => caption(photo, value)} /> : photo.caption && <p>{photo.caption}</p>}
        {message && <p role="status">{message}</p>}
      </footer>
    </div>
  </dialog>
}

export function PlacePhotos({ tripId, placeId, place, editable, online, owner, pendingChanged }: {
  tripId: string; placeId: string; place: string; editable: boolean; online: boolean; owner: boolean;
  pendingChanged: (paths: string[]) => void;
}) {
  const ref = useMemo(() => photosRef(tripId, placeId), [tripId, placeId])
  const input = useRef<HTMLInputElement>(null)
  const uploadLock = useRef(false)
  const [photos, setPhotos] = useState<PhotoEntry[]>()
  const [selected, select] = useState<string>()
  const [progress, setProgress] = useState('')
  const [message, showMessage] = useNetworkMessage()
  const uploadAction = useAction()
  const removeAction = useAction()
  const [cacheError, setCacheError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const index = photos?.findIndex(photo => photo.id === selected) ?? -1
  const atLimit = (photos?.length ?? 0) >= photoLimit
  function showFailure(error: unknown, message: string) {
    if (!isDatabaseClosingError(error)) showMessage(message)
  }
  function clearMessages() {
    showMessage('')
    uploadAction.setError('')
    removeAction.setError('')
  }
  useEffect(() => {
    const stop = watchCachedPhotos(ref, rows => {
      setPhotos(rows)
      pendingChanged(rows.filter(photo => photo.pending).map(photo => `${ref.path}/${photo.id}`))
      setCacheError(false)
      select(id => rows.some(photo => photo.id === id) ? id : undefined)
    }, () => setCacheError(true))
    return () => { stop(); pendingChanged([]) }
  }, [ref, pendingChanged])
  useEffect(() => {
    if (online) return watchPhotoUpdates(ref, photoDownloadReporter(ref, owner), setRetrying)
  }, [ref, online, owner])

  async function upload(files: File[]) {
    if (!editable || uploadLock.current || !photos || !files.length) return
    if (!navigator.onLine) { showMessage(offlineHint); return }
    if (files.length + photos.length > photoLimit) { showMessage('每個地點最多可加入 5 張照片'); return }
    uploadLock.current = true
    clearMessages()
    try {
      const processed: ProcessedPhoto[] = []
      for (const file of files) {
        setProgress(`處理照片 ${processed.length + 1}/${files.length}…`)
        processed.push(await processPhoto(file))
        if (uploadAction.signal.aborted) return
      }
      setProgress(`上傳 ${processed.length} 張照片…`)
      await uploadAction.run(() => addPhotos(ref, processed, place, owner, uploadAction.signal), error => error instanceof Error && !('code' in error)
        ? error.message : '無法上傳照片，請確認網路與剩餘張數後重試。', 'submit')
    } catch (error) {
      if (!uploadAction.signal.aborted) showFailure(error, error instanceof Error && !('code' in error) ? error.message : '無法上傳照片，請確認網路與剩餘張數後重試。')
    } finally {
      if (!uploadAction.signal.aborted) setProgress('')
      uploadLock.current = false
    }
  }

  const uploadClipboard = useEffectEvent((files: File[]) => { void upload(files) })
  useEffect(() => {
    if (!editable) return
    function paste(event: ClipboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) return
      const images = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'))
      if (images.length) { event.preventDefault(); uploadClipboard(images) }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [editable])

  function move(from: number, to: number) {
    const rows = [...photos!]
    const selectedPhoto = rows[from]
    rows[from] = rows[to]
    rows[to] = selectedPhoto
    void reorderPhotos(ref, rows, place).catch(error => showFailure(error, '無法調整照片順序，請稍後重試。'))
  }

  function remove(photo: PhotoEntry) {
    if (!navigator.onLine) { showMessage(offlineHint); return }
    if (removeAction.busy) return
    if (window.confirm('確定要刪除這張照片？')) {
      clearMessages()
      select(undefined)
      void removeAction.run(() => removePhoto(ref, photo.id, place), '無法刪除照片，請稍後重試。', 'submit')
    }
  }

  if (!editable && !photos?.length && !retrying && !cacheError) return null
  return <section className="place-photos" aria-label="地點照片">
    <h3>照片</h3>{editable &&
      <input type="file" accept="image/*" multiple hidden ref={input} aria-label="選取照片" onChange={event => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        void upload(files)
      }} />}
    <ul className="photo-strip">{photos?.map((photo, i) => <li key={photo.id}>
      <button onClick={() => { clearMessages(); select(photo.id) }} aria-label={`開啟照片 ${i + 1}${photo.caption ? `：${photo.caption}` : ''}`}>
        <PhotoImage photo={photo} alt="" />
      </button>
    </li>)}{editable && !atLimit && <li><button disabled={!!progress || !photos} className={!online ? 'needs-network photo-add' : 'photo-add'}
      aria-label="加入照片" aria-disabled={!online} onClick={() => { if (!navigator.onLine) showMessage(offlineHint); else input.current?.click() }}>
      ＋{!online && <small>需要網路</small>}</button></li>}</ul>
    {atLimit && editable && <p>已達 5 張照片上限</p>}
    {progress && <p role="status">{progress}</p>}
    {(cacheError || online && retrying) && <p role="status">{cacheError ? '無法讀取本機照片。' : '照片正在重新連線…'}</p>}
    <ServerWait action={uploadAction} />
    <ServerWait action={removeAction} />
    {(message || uploadAction.error || removeAction.error) && index < 0 && <p role="status">{message || uploadAction.error || removeAction.error}</p>}
    {photos && index >= 0 && <PhotoViewer photos={photos} index={index} place={place} editable={editable} online={online}
      select={select} close={() => { select(undefined); clearMessages() }} caption={(photo, value) => {
        void changePhotoCaption(ref, photo.id, value, place).catch(error => showFailure(error, '無法儲存照片說明，請稍後重試。'))
      }} move={move} remove={remove} removing={removeAction.busy} message={message || uploadAction.error || removeAction.error} />}
  </section>
}
