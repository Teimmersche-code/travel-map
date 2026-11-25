import { useEffect, useState } from 'react'
import { doc, onSnapshot, setDoc, updateDoc, type DocumentSnapshot } from 'firebase/firestore'
import { spikeFirestore } from './firebase-client'
import { useSpikeGoogleUser } from './spike-user'

type Props = { record: (result: string) => void }

export function FirestoreCacheTest({ record }: Props) {
  const user = useSpikeGoogleUser()
  return user ? <NoteTest key={user.uid} uid={user.uid} record={record}/> :
    <p>先到「主畫面 Google 登入」以 Google 登入，再回來開啟測試。</p>
}

function NoteTest({ uid, record }: Props & { uid: string }) {
  const [reference] = useState(() => doc(spikeFirestore(), 'spikeUsers', uid))
  const [snapshot, setSnapshot] = useState<DocumentSnapshot>()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(reference, { includeMetadataChanges: true }, value => {
    setSnapshot(value)
    setError('')
    if (!value.exists()) return
    const { fromCache, hasPendingWrites } = value.metadata
    record((fromCache ? '本機快取' : '伺服器') + '讀取：' + value.get('note') +
      '，hasPendingWrites=' + hasPendingWrites)
  }, failure => {
    setError(String(failure))
    record('讀取失敗：' + String(failure))
  }), [reference, record])

  function write(initial: boolean) {
    const note = initial ? '星港測試備註' : draft.trim()
    if (!note) return
    setError('')
    const result = initial ? setDoc(reference, { note }) : updateDoc(reference, { note })
    result.then(() => record('伺服器已確認寫入：' + note)).catch(failure => {
      setError(String(failure))
      record('寫入失敗：' + String(failure))
    })
  }

  return <section>
    <p>請只輸入虛構文字。Windows Chrome 使用同一 Google 測試帳號即可觀察同步。</p>
    <p>帳號 UID 末四碼：{uid.slice(-4)}</p>
    <p role="status">{snapshot ? (snapshot.metadata.fromCache ? '本機快取' : '伺服器') +
      '，hasPendingWrites=' + snapshot.metadata.hasPendingWrites : '等待 Firestore 讀取'}</p>
    <p>目前備註：{snapshot?.exists() ? snapshot.get('note') : '尚無資料'}</p>
    {snapshot && !snapshot.exists() && !snapshot.metadata.fromCache &&
      <button onClick={() => write(true)}>建立測試備註</button>}
    {snapshot?.exists() && <>
      <label>新的虛構備註 <input value={draft} maxLength={120}
        onChange={event => setDraft(event.target.value)}/></label>
      <button disabled={!draft.trim() || draft.trim() === snapshot.get('note')}
        onClick={() => write(false)}>更新備註欄位</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>
}
