import { useId, useState } from 'react'
import type { Segment } from '../model'
import type { PlaceEntry } from '../places/data'
import { legId, type LegEntry, type OptionEntry } from './data'
import { DEFAULT_VISIBLE_TRANSIT_OPTIONS, formatNowDepartures, formatWeekdayHeadway,
  type TransitOption, type TransitVariant } from './journeys'
import { draftLabel, modeIcons, modeLabels, optionLetter, optionMode, primaryOption, relocationHint,
  routeDuration, routeMetrics, routeNeedsRefresh } from './route-view'
import type { Routes } from './useRoutes'

function segmentSummary(segment: Segment) {
  return [segment.line || modeLabels[segment.mode], segment.headsign && '往 ' + segment.headsign,
    routeDuration(segment.durationMin)].filter(Boolean).join(' ')
}

function RouteSources() {
  return <footer className="route-sources">
    <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">路線：Transitous</a>
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    <a href="https://github.com/Teimmersche-code/travel-map" target="_blank" rel="noreferrer">原始碼與聯絡方式</a>
  </footer>
}

function OptionNote({ option, editable, save }: { option: OptionEntry; editable: boolean; save: (note: string) => void }) {
  const [edit, setEdit] = useState<string>()
  if (edit !== undefined) return <form onSubmit={event => { event.preventDefault(); save(edit); setEdit(undefined) }}>
    <label>方案備註<textarea rows={3} maxLength={5000} value={edit} onChange={event => setEdit(event.target.value)} /></label>
    <div className="buttons"><button type="button" onClick={() => setEdit(undefined)}>取消</button><button>儲存備註</button></div>
  </form>
  return <div className="route-note">
    {option.note && <p className="place-note">{option.note}</p>}
    {editable && <button onClick={() => setEdit(option.note)}>編輯備註</button>}
  </div>
}

function TransitResults({ results, editable, close, toggle, toggleVariants, save }: {
  results: NonNullable<Routes['results']>; editable: boolean; close: () => void;
  toggle: () => void; toggleVariants: (key: string) => void; save: (option: TransitOption, variant: TransitVariant) => void;
}) {
  const resultId = useId()
  function saveButton(option: TransitOption, variant: TransitVariant) {
    return editable && <button className="primary" onClick={() => save(option, variant)}>
      {results.replaceId ? '取代方案' : '儲存為方案'}</button>
  }

  function row({ option, showVariants, slowerThanWalkMinutes }: typeof results.visibleOptions[number], index: number) {
    const { representative, variants } = option
    const variantId = `${resultId}-variants-${index}`
    return <li key={option.key}>
      <strong>{routeMetrics(representative.durationMin, representative.distanceM)} · 轉乘 {representative.transfers} 次</strong>
      {slowerThanWalkMinutes !== null && <p className="route-warning">比步行（{slowerThanWalkMinutes} 分）慢</p>}
      <p>{representative.segments.map(segmentSummary).join(' → ')}</p>
      <p className="route-meta">{results.window.date} {results.window.basis === 'now' ?
        formatNowDepartures(results.window, representative.departures) : formatWeekdayHeadway(option.departuresInWindow)}</p>
      <div className="buttons">
        {saveButton(option, representative)}
        {variants.length > 0 && <button aria-expanded={showVariants} aria-controls={variantId} onClick={() => toggleVariants(option.key)}>
          {showVariants ? '收合其他接駁方式' : `其他接駁方式 ${variants.length} 種`}
        </button>}
      </div>
      {variants.length > 0 && <ol id={variantId} className="route-options route-variants" hidden={!showVariants}>
        {showVariants && variants.map((variant, index) => <li key={index}>
          <strong>{routeDuration(variant.durationMin)}</strong>
          <p>{variant.segments.map(segmentSummary).join(' → ')}</p>
          {results.window.basis === 'now' && <p className="route-meta">{formatNowDepartures(results.window, variant.departures)}</p>}
          {saveButton(option, variant)}
        </li>)}
      </ol>}
    </li>
  }
  return <section className="route-results" aria-label="大眾運輸查詢結果">
    <header><h3>大眾運輸查詢結果</h3><button onClick={close}>關閉結果</button></header>
    {results.visibleOptions.length ? <>
      <ol className="route-options">{results.visibleOptions.slice(0, DEFAULT_VISIBLE_TRANSIT_OPTIONS).map(row)}</ol>
      {results.otherCount > 0 && <>
        <button aria-expanded={results.showOther} aria-controls="other-transit-options" onClick={toggle}>
          {results.showOther ? '收合' : '顯示'}其他 {results.otherCount} 種
        </button>
        <ol className="route-options" id="other-transit-options" hidden={!results.showOther}>
          {results.visibleOptions.slice(DEFAULT_VISIBLE_TRANSIT_OPTIONS).map((option, index) =>
            row(option, DEFAULT_VISIBLE_TRANSIT_OPTIONS + index))}
        </ol>
      </>}
    </> : <div role="status">
      <p>查無大眾運輸路線</p>
      <p>起點或終點附近步行 15 分內可能沒有車站。可把最近的車站、纜車站或登山口新增為地點，分段建立連線。</p>
    </div>}
    <RouteSources />
  </section>
}

export function ConnectionPanel({ routes, leg, from, to, editable, online }: {
  routes: Routes; leg: LegEntry; from: PlaceEntry; to: PlaceEntry; editable: boolean; online: boolean;
}) {
  const options = routes.optionsFor(leg.id)
  const invalid = routes.invalidFor(leg.id)
  const primary = primaryOption(leg, options)
  const returnExists = routes.connections.some(item => item.id === legId(to.id, from.id))
  const results = routes.results
  function queryButton(label: string, action: () => void) {
    return <button className={online ? undefined : 'needs-network'} disabled={routes.busy}
      onClick={action}>{routes.busy ? '查詢中' : label}</button>
  }

  return <section className="place-detail route-panel" aria-label="連線面板">
    <header><h2>{from.name} → {to.name}</h2><button onClick={() => routes.open(undefined)}>關閉連線</button></header>
    {routeNeedsRefresh(leg, options, from, to) && <p className="route-warning">{relocationHint}</p>}
    {!options.length && <p>{leg.draftKind === 'walk' && '🚶 '}{draftLabel(leg, from, to)}
      {leg.draftDistanceM !== null && ' · ' + routeMetrics(null, leg.draftDistanceM)}</p>}
    {editable && <div className="buttons">
      {!options.length && leg.draftKind === 'walk' && <button onClick={() => routes.confirmWalk(leg)}>確認步行</button>}
      {queryButton(leg.draftKind === 'pending' ? '查詢' : '重新查詢步行', () => routes.queryDraft(leg))}
      {queryButton('查詢大眾運輸', () => routes.query(leg, 'weekdayDaytime'))}
      {queryButton('現在出發', () => routes.query(leg, 'now'))}
      {!returnExists && <button disabled={routes.busy} onClick={() => routes.returnTrip(leg)}>
        {routes.busy ? '查詢中' : '建立回程'}</button>}
    </div>}
    {!!options.length && <ol className="route-options">
      {options.map((option, index) => {
        const mode = optionMode(option)
        const selected = primary?.id === option.id
        const basis = option.queryBasis
        return <li key={option.id}>
          <h3>{optionLetter(index)} <span aria-hidden="true">{modeIcons[mode]}</span> {modeLabels[mode]}
            {' '}{routeMetrics(option.durationMin, option.distanceM)}{selected && <small>主要方案</small>}</h3>
          {basis && <p className="route-meta">
            {option.queryDate}{' '}{option.departuresInWindow ? basis === 'weekdayDaytime' ?
              formatWeekdayHeadway(option.departuresInWindow) : `現在出發查詢 · 此時段 ${option.departuresInWindow} 班` : ''}
          </p>}
          <ol className="route-segments">
            {option.segments.map((segment, i) => <li key={i}>
              <strong>{segmentSummary(segment)}</strong>
              <span>{[segment.fromName && segment.toName ? segment.fromName + ' → ' + segment.toName :
                segment.fromName || segment.toName, segment.platform && '月台／站位 ' + segment.platform,
              segment.stops !== null && segment.stops + ' 站'].filter(Boolean).join(' · ')}</span>
            </li>)}
          </ol>
          <OptionNote option={option} editable={editable} save={note => routes.saveNote(option, note)} />
          {editable && <div className="buttons">
            {!selected && <button onClick={() => routes.choosePrimary(leg, option)}>設為主要方案</button>}
            {basis && queryButton('重新查詢', () => routes.query(leg, basis, option.id))}
            <button onClick={() => {
              if (window.confirm(`確定刪除方案 ${optionLetter(index)}？`)) routes.removeOptions(leg, [option.id])
            }}>刪除方案</button>
          </div>}
        </li>
      })}
    </ol>}
    {!!invalid.length && <div className="buttons">
      <p className="route-warning">{invalid.length} 個方案格式錯誤</p>
      {editable && <button onClick={() => {
        if (window.confirm(`確定刪除這 ${invalid.length} 個格式錯誤的方案？`)) routes.removeOptions(leg, invalid.map(item => item.id))
      }}>刪除格式錯誤的方案</button>}
    </div>}
    {results && <TransitResults results={results} editable={editable}
      close={() => routes.open(leg.id)} toggle={routes.toggleOtherResults} toggleVariants={routes.toggleVariants}
      save={(option, variant) => routes.saveResult(leg, option, variant)} />}
    {editable && <button className="route-delete" onClick={() => {
      if (window.confirm('確定刪除這條連線及全部方案？')) routes.removeLeg(leg)
    }}>刪除連線</button>}
    <RouteSources />
  </section>
}
