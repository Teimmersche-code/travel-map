import type { User } from 'firebase/auth'
import { useState, type ReactNode } from 'react'
import type { Region } from '../model'
import type { TripEntry } from '../trips/data'
import { ActionButton, BottomSheet, FinePrint, GroupCard, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'
import { formatMB } from './catalog'
import { mapLimitMessage } from './edit-regions'
import { coversPlace, type MapGroup } from './map-plan'
import { mapBytes, mapMonth, prepareAction, prepareSecondaryAction } from './prepare-state'
import { regionLabel, regionLimit, validMapLabel } from './regions'
import { usePrepareMaps } from './use-prepare-maps'
import { usePreparePhotos } from './use-prepare-photos'

type StepState = 'done' | 'working' | 'waiting' | 'attention'

function Step({ state, children, detail, below }: { state: StepState; children: ReactNode; detail?: string; below?: ReactNode }) {
  const symbols: Record<StepState, string> = { done: '✓', working: '◔', waiting: '○', attention: '⚠' }
  const meanings: Record<StepState, string> = { done: '完成', working: '進行中', waiting: '未開始', attention: '需處理' }
  return <div className="prepare-step">
    <span className={state === 'attention' ? 'danger-text' : ''} aria-label={meanings[state]}>{symbols[state]}</span>
    <div><div className="prepare-step-label"><span>{children}</span>{detail && <small>{detail}</small>}</div>{below}</div>
  </div>
}

function DownloadHint({ regions }: { regions: Region[] }) {
  return mapBytes(regions) > 300_000_000
    ? <FinePrint>下載量較大，建議分兩天、與旅伴錯開下載</FinePrint> : null
}

const approximate = (list: Region[]) => `約 ${formatMB(mapBytes(list))}`

function RenameMap({ initial, online, close, save }: { initial: string; online: boolean; close: () => void; save: (label: string) => void }) {
  const [label, setLabel] = useState(initial)
  const dismiss = useFormDismiss(label)
  return <><BottomSheet title="修改地圖名稱" close={() => dismiss.request(close)}
    formAction={{ formId: 'prepare-map-label', label: '儲存', disabled: !validMapLabel(label) || !online }}>
    <form id="prepare-map-label" className="sheet-form" onSubmit={event => {
      event.preventDefault()
      if (!online || !validMapLabel(label)) return
      save(label)
      close()
    }}>
      <label>顯示名稱<input value={label} maxLength={80} onChange={event => setLabel(event.target.value)} /></label>
      {!online && <FinePrint>需要網路</FinePrint>}
    </form>
  </BottomSheet>{dismiss.confirmation}</>
}

export default function PrepareOffline({ trip, user, online, close, restoreError }: {
  trip: TripEntry; user: User; online: boolean; close: () => void; restoreError?: string;
}) {
  const owner = trip.ownerUid === user.uid
  const archived = trip.status === 'archived'
  const photos = usePreparePhotos(trip.id, user.uid, owner, online)
  const maps = usePrepareMaps(trip, user, photos.planning, online)
  const [editing, setEditing] = useState<{ group: MapGroup; label: string }>()
  const locked = !!maps.operation
  const downloading = maps.operation === 'download'
  const needsNetwork = !online ? '需要網路' : undefined
  const downloaded = maps.rows.filter(row => row.saved).length
  const available = maps.available.map(item => item.region)
  const canAdd = maps.editable && maps.host.fetchedAt !== null && !maps.checkingHost
  const done = !!maps.regions && !!maps.installed && !maps.storageError && !maps.checkingHost && !maps.checkingJob &&
    photos.complete && maps.rows.every(row => row.saved || !archived && row.removed) &&
    !maps.updates.length && !maps.building && !maps.operation &&
    (!maps.editable || !!maps.plan && !maps.groups.length && !available.length)
  const downloads = { retryDownload: maps.unfinished.length, download: maps.newDownloads.length, update: maps.updates.length }
  const action = prepareAction({
    retryBuild: maps.authorized && maps.retryBuild, build: maps.authorized ? maps.groups.length : 0,
    join: maps.editable && (!maps.groups.length || maps.authorized) ? available.length : 0, building: maps.building,
    ...downloads, ready: done,
  })
  const secondary = action === 'retryBuild' ? prepareSecondaryAction({ join: available.length, ...downloads }) : undefined
  const buildBlock = maps.buildDisabled || (!canAdd ? '處理中' : undefined)
  const joinLimit = maps.rows.filter(row => !row.removed && maps.host.regions.some(region => region.file === row.region.file)).length
    + available.length > regionLimit
  const joinBlock = needsNetwork || (joinLimit ? mapLimitMessage : !canAdd ? '處理中' : undefined)
  const mapIssue = !maps.regions || !!maps.storageError || !!maps.recap || !!maps.downloadFailure ||
    !!maps.groups.length || !!available.length || !!maps.newDownloads.length || !!maps.updates.length ||
    (!maps.checkingHost && maps.host.fetchedAt === null)
  const mapDetail = maps.building ? '打包中' : maps.groups.length ? `缺 ${maps.groups.length} 張`
    : available.length ? `${available.length} 張待加入` : maps.newDownloads.length ? `${maps.newDownloads.length} 張未下載`
    : maps.updates.length ? '有新版本' : undefined
  const { ready, total, failedIds, data } = photos.summary
  const buildJob = maps.activeBuild
  const minutes = buildJob ? Math.max(0, Math.floor((Date.now() - Date.parse(buildJob.requestedAt)) / 60_000)) : 0
  const buildStatus = <><progress aria-label="打包進度" max={1} value={maps.progress} />
    <small>已開始 {minutes} 分鐘 · 可以先關掉 App</small></>

  function photoName(id: string) {
    return photos.planning.places?.find(place => place.id === id)?.name
  }

  function downloadButton(action: 'retryDownload' | 'download' | 'update', variant: 'primary' | 'secondary') {
    const list = action === 'retryDownload' ? maps.unfinished : action === 'download' ? maps.newDownloads : maps.updates
    const text = action === 'retryDownload' ? `繼續下載（剩 ${list.length} 張，${approximate(list)}）`
      : `${action === 'update' ? '更新地圖' : '下載地圖'}（${approximate(list)}）`
    return <><ActionButton variant={variant} disabled={locked || !online} onClick={() => maps.download(list)}>{text}</ActionButton>
      {needsNetwork && <FinePrint>{needsNetwork}</FinePrint>}<DownloadHint regions={list} /></>
  }

  function primary() {
    const retry = action === 'retryBuild'
    if (retry || action === 'build') {
      const block = maps.groupBuildDisabled || buildBlock
      return <><ActionButton variant="primary" disabled={locked || !!block} onClick={() => maps.build()}>
        {retry ? '重試打包' : `打包缺少的地圖（${maps.groups.length} 張）`}
      </ActionButton>{block && <FinePrint>{block}</FinePrint>}</>
    }
    if (action === 'join') {
      return <><ActionButton variant="primary" disabled={locked || !!joinBlock} onClick={() => maps.join(false)}>
        加入並下載（{available.length} 張，{approximate(available)}）
      </ActionButton>{joinBlock && <FinePrint>{joinBlock}</FinePrint>}<DownloadHint regions={available} /></>
    }
    if (action === 'retryDownload' || action === 'download' || action === 'update') {
      return downloadButton(action, 'primary')
    }
    if (action === 'done' && !archived) return <ActionButton variant="primary" onClick={close}>完成</ActionButton>
  }

  return <section className="offline-maps prepare-offline" aria-label="準備離線">
    <TopBar className="page-topbar" title={<h1>準備離線</h1>}
      leading={<ActionButton variant="icon" aria-label="關閉準備離線" onClick={close}><Icon name="back" /></ActionButton>} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {done && <p role="status"><strong>可以離線使用了</strong></p>}
    <GroupCard><div className="prepare-steps">
      <Step state={photos.error ? 'attention' : data ? 'done' : photos.busy ? 'working' : 'waiting'}>行程資料</Step>
      <Step state={failedIds.length ? 'attention' : photos.complete ? 'done' : photos.busy ? 'working' : 'waiting'}
        below={<><progress aria-label="照片進度" max={total || 1} value={photos.complete ? total || 1 : ready} />
          {failedIds.length > 0 && <div className="prepare-photo-failures">
            <ul className="plain-list">{failedIds.map(id => <li key={id}>{photoName(id) ?? '地點'}的照片準備失敗</li>)}</ul>
            <ActionButton variant="small" disabled={locked || photos.busy || !online} onClick={photos.retry}>
              重試{needsNetwork && <small>{needsNetwork}</small>}
            </ActionButton>
          </div>}</>}>照片 {ready}/{total}</Step>
      <Step state={maps.building || downloading || maps.checkingHost || !maps.installed && !maps.storageError ? 'working'
        : mapIssue ? 'attention' : 'done'} detail={mapDetail}>地圖 {downloaded}/{maps.rows.length}</Step>
    </div></GroupCard>
    {photos.error && <div className="prepare-photo-failures"><WarningLine>{photos.error}</WarningLine>
      <ActionButton variant="small" disabled={locked || photos.busy || !online} onClick={photos.retry}>
        重試{needsNetwork && <small>{needsNetwork}</small>}
      </ActionButton></div>}
    {!maps.regions && <WarningLine>行程的離線地圖清單格式錯誤。</WarningLine>}
    {!maps.checkingHost && maps.host.fetchedAt === null && <WarningLine>{maps.manifestError}</WarningLine>}
    {maps.storageError && <WarningLine>{maps.storageError}</WarningLine>}
    {maps.jobError && <WarningLine>{maps.jobError}</WarningLine>}
    {maps.recap && <WarningLine>{maps.recap}</WarningLine>}
    {maps.error && <WarningLine>{maps.error}</WarningLine>}
    {maps.editable && (maps.groups.length > 0 || maps.available.length > 0) && <GroupCard title="缺少地圖的地點">
      <ul className="map-files plain-list">{maps.available.map(({ region, places }) => <li key={region.file}>
        <strong>{regionLabel(region)}附近 · {places.length} 個地點</strong>
        <small>主機上已有「{regionLabel(region)}」· {mapMonth(region.builtAt)} 打包</small>
      </li>)}
        {maps.groups.map((group, index) => {
          const title = maps.named[index]
          const building = buildJob?.maps.some(item => item.bbox && group.places.some(place => coversPlace(item.bbox!, place)))
          return <li key={group.bbox.join(',')}>
            <strong>{title.named ? `${title.city}附近 · ` : online ? '查詢城市中 · ' : ''}{group.places.length} 個地點</strong>
            {building ? buildStatus : (title.named || online) && <div className="prepare-map-edit">
              <small>{title.named ? `打包成「${title.label}」` : '正在查詢地圖名稱'}</small>
              <ActionButton variant="icon" aria-label="修改地圖名稱" disabled={locked || !online || !!buildJob || !title.named}
                onClick={() => setEditing({ group, label: title.label })}><Icon name="pencil" /></ActionButton>
            </div>}
          </li>
        })}
      </ul>
    </GroupCard>}
    {maps.editable && available.length > 0 && !maps.building && (!maps.groups.length || maps.retryBuild) &&
      <GroupCard title="可加入的地圖"><ul className="map-files plain-list">{available.map(region => <li key={region.file}>
        <strong>{regionLabel(region)}{maps.lastSuccess?.maps.some(map => map.name === region.name) && '（剛完成）'}</strong>
        <small>約 {formatMB(region.sizeBytes)} · {mapMonth(region.builtAt)} 打包</small>
      </li>)}</ul></GroupCard>}
    <GroupCard title={`這個行程的地圖 ${maps.rows.length}/${regionLimit}`}>
      {maps.rows.length ? <ul className="map-files plain-list">{maps.rows.map(({ region, label, saved, update, removed }) => {
        const old = maps.old.some(item => item.file === region.file)
        const failed = maps.downloadFailure?.file === region.file && maps.downloadFailure
        const rebuildWarning = maps.rebuildWarnings.get(region.file)
        const current = maps.downloadProgress?.region.file === region.file ? maps.downloadProgress : undefined
        const rebuilding = buildJob?.maps.some(map => map.name === region.name)
        return <li key={region.file}>
          <div className="prepare-map-row">
            <div><strong>{label}</strong>
              <small>約 {formatMB(region.sizeBytes)} · {mapMonth(region.builtAt)} 打包 · {update ? '有新版本' : saved ? '已下載' : '未下載'}</small>
              {update && saved && <small>這台裝置上是 {mapMonth(saved.builtAt)} 的版本，仍可離線使用</small>}
              {old && <small>已打包超過 1 年，可重新打包</small>}
              {removed && <small>已從主機刪除</small>}
            </div>
            {maps.editable && !locked && <MoreMenu label={`${label}操作`} inline>
              {maps.authorized && <button disabled={!!buildBlock || removed || !maps.host.regions.some(item => item.file === region.file)}
                onClick={() => maps.build([region.file])}>重新打包{buildBlock && <small>{buildBlock}</small>}</button>}
              <button disabled={!online} onClick={() => maps.remove(region.file)}>移出行程{needsNetwork && <small>{needsNetwork}</small>}</button>
            </MoreMenu>}
          </div>
          {rebuilding && buildStatus}
          {current && <progress aria-label={`${label}下載進度`} max={current.region.sizeBytes} value={current.received} />}
          {failed && <WarningLine>{failed.message}</WarningLine>}
          {rebuildWarning && <WarningLine>{rebuildWarning}</WarningLine>}
        </li>
      })}</ul> : <p className="ui-fine-print">行程尚未加入地圖。</p>}
    </GroupCard>
    {maps.companionMissing > 0 && <FinePrint>有 {maps.companionMissing} 個地點不在離線地圖範圍內，可請行程擁有者補打包</FinePrint>}
    {downloading && <FinePrint>下載中請停在這個畫面</FinePrint>}
    {maps.old.length > 0 && maps.authorized && <div className="prepare-secondary">
      <ActionButton disabled={locked || !!buildBlock} onClick={() => maps.build(maps.old.map(item => item.file))}>
        重新打包舊地圖（{maps.old.length} 張）
      </ActionButton>{buildBlock && <FinePrint>{buildBlock}</FinePrint>}
    </div>}
    <div className="prepare-actions">
      {maps.waiting && <WarningLine>還在等伺服器回應，請確認網路連線。網路恢復後會自動完成。</WarningLine>}
      {primary()}
      {secondary === 'join' && <div className="prepare-secondary">
        <ActionButton disabled={locked || !!joinBlock} onClick={() => maps.join(true)}>
          先加入並下載現成地圖（{available.length} 張）
        </ActionButton>{joinBlock && <FinePrint>{joinBlock}</FinePrint>}<DownloadHint regions={available} />
      </div>}
      {secondary && secondary !== 'join' && <div className="prepare-secondary">{downloadButton(secondary, 'secondary')}</div>}
    </div>
    <FinePrint>剩餘空間 {maps.space === undefined ? '無法估計' : formatMB(maps.space)}<br />
      今日已下載 {formatMB(maps.used)}（本機估計，太平洋時間午夜換日）<br />
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
    </FinePrint>
    {editing && !locked && <RenameMap initial={editing.label} online={online} close={() => setEditing(undefined)}
      save={label => maps.rename(editing.group, label)} />}
  </section>
}
