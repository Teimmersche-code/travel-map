import { useEffect, useState } from 'react'
import { Bytes, doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore'
import { auth, spikeFirestore } from './firebase-client'
import { compressPhoto, hasExif, photoByteLimit } from './photo-jpeg'
import { useSpikeGoogleUser } from './spike-user'

type Props = { record: (result: string) => void }

export function PhotoTest({ record }: Props) {
  const user = useSpikeGoogleUser()
  return user ? <PhotoFlow key={user.uid} uid={user.uid} record={record}/> :
    <p>先到「主畫面 Google 登入」以 Google 登入，再回來開啟測試。</p>
}

function PhotoFlow({ uid, record }: Props & { uid: string }) {
  const [reference] = useState(() => doc(spikeFirestore(), 'spikeUsers', uid, 'photos', '0'))
  const [file, setFile] = useState<File>()
  const [saved, setSaved] = useState<Bytes>()
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!saved) { setPreview(''); return }
    const url = URL.createObjectURL(new Blob([saved.toUint8Array().slice()], { type: 'image/jpeg' }))
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [saved])

  async function read(expected?: Uint8Array) {
    const snapshot = await getDocFromServer(reference)
    if (!snapshot.exists()) throw new Error('伺服器沒有測試照片')
    if (snapshot.metadata.hasPendingWrites) throw new Error('照片尚未由伺服器確認')
    const data = snapshot.get('data')
    if (!(data instanceof Bytes)) throw new Error('Firestore 回傳資料並非 Bytes')
    const bytes = data.toUint8Array()
    if (bytes.length > photoByteLimit || hasExif(bytes)) throw new Error('讀回的 JPEG 大小或 EXIF 檢查未通過')
    if (expected && (bytes.length !== expected.length || !bytes.every((byte, index) => byte === expected[index]))) {
      throw new Error('讀回的 Bytes 與上傳內容不一致')
    }
    setSaved(data)
    const result = '伺服器讀回 JPEG：' + bytes.length + ' bytes，無 EXIF' + (expected ? '，Bytes 與上傳一致' : '')
    setMessage(result)
    record(result)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setSaved(undefined)
    setError('')
    setMessage('')
    try {
      if (!navigator.onLine) throw new Error('此功能需要網路')
      await action()
    } catch (failure) {
      setError(String(failure))
      record('照片測試失敗：' + String(failure))
    } finally { setBusy(false) }
  }

  async function upload(selected: File) {
    const inputInfo = '輸入類型 ' + (selected.type || '未提供') + '，' + selected.size + ' bytes'
    record(inputInfo)
    const { bytes, width, height, quality } = await compressPhoto(selected, record)
    record('輸出 JPEG：' + width + ' × ' + height + '，' + bytes.length + ' bytes，品質 ' + quality + '，無 EXIF')
    if (auth.currentUser?.uid !== uid) throw new Error('處理期間登入身分已變更')
    await setDoc(reference, {
      data: Bytes.fromUint8Array(bytes), width, height, caption: '星港測試照片', order: 0,
      createdAt: serverTimestamp(), createdBy: uid
    })
    await read(bytes)
  }

  return <section>
    <p>請選測試用照片。本頁每個帳號使用固定的測試欄位，再次上傳會覆蓋前一張。</p>
    <label>選取測試照片 <input type="file" accept="image/*" disabled={busy}
      onChange={event => setFile(event.target.files?.[0])}/></label>
    {file && <p>輸入類型 {file.type || '未提供'}，{file.size} bytes</p>}
    <button disabled={busy || !file} onClick={() => file && void run(() => upload(file))}>壓縮、上傳並讀回</button>
    <button disabled={busy} onClick={() => void run(() => read())}>從伺服器讀取測試照片</button>
    <p role="status">{busy ? '處理中' : message}</p>
    {error && <p role="alert">{error}</p>}
    {preview && <img src={preview} alt="從 Firestore 讀回的測試照片" style={{ maxWidth: '100%', maxHeight: '28rem' }}
      onLoad={() => record('讀回的照片已顯示')}
      onError={() => { setError('讀回的照片無法顯示'); record('讀回的照片無法顯示') }}/>}
  </section>
}
