import { useEffect, useId, useRef, useState } from 'react'
import type { Segment } from '../model'
import type { PlaceEntry } from '../places/data'
import { legId, type LegEntry, type OptionEntry } from './data'
import { DEFAULT_VISIBLE_TRANSIT_OPTIONS, formatNowDepartures, formatNowQuery, formatWeekdayHeadway,
  formatWeekdayQuery, noTransitResults,
  type TransitOption, type TransitVariant } from './journeys'
import { placeTimezone } from './place-timezone'
import { OptionDetailsEditor } from './OptionDetailsEditor'
import { replacementPrompt, type ReplacementChoice } from './route-replacement'
import { draftLabel, manualSegmentLabels, modeIcons, modeLabels, optionLetter, optionMetrics, optionMode, primaryOption,
  relocationHint, routeDuration, routeMetrics, routeNeedsRefresh, segmentEndpoints } from './route-view'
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

function ReplaceMetricsDialog({ labels, choose, cancel }: {
  labels: Record<ReplacementChoice, string>; choose: (choice: ReplacementChoice) => void; cancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])
  return <dialog ref={dialog} className="route-replace-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); cancel() }}>
    <h3 id={titleId}>取代方案的時間與距離</h3>
    <div className="buttons">
      <button onClick={cancel}>取消</button>
      <button onClick={() => choose('keep')}>{labels.keep}</button>
      <button className="primary" onClick={() => choose('query')}>{labels.query}</button>
    </div>
  </dialog>
}

function TransitResults({ results, replacing, editable, close, toggle, toggleVariants, save }: {
  results: NonNullable<Routes['results']>; replacing?: OptionEntry; editable: boolean; close: () => void;
  toggle: () => void; toggleVariants: (key: string) => void;
  save: (option: TransitOption, variant: TransitVariant, choice?: ReplacementChoice) => void;
}) {
  const resultId = useId()
  const [candidate, setCandidate] = useState<{ option: TransitOption; variant: TransitVariant }>()
  const labels = candidate && replacing && replacementPrompt(replacing, candidate.variant)
  function saveButton(option: TransitOption, variant: TransitVariant) {
    return editable && <button className="primary" disabled={!!results.replaceId && !replacing} onClick={() => {
      if (replacing && replacementPrompt(replacing, variant)) setCandidate({ option, variant })
      else save(option, variant)
    }}>
      {results.replaceId ? '取代方案' : '儲存為方案'}</button>
  }

  function row({ option, showVariants, slowerThanWalkMinutes }: typeof results.visibleOptions[number], index: number) {
    const { representative, variants } = option
    const variantId = `${resultId}-variants-${index}`
    return <li key={option.key}>
      <strong>{routeMetrics(representative.durationMin, representative.distanceM)} · 轉乘 {representative.transfers} 次</strong>
      {slowerThanWalkMinutes !== null && <p className="route-warning">比步行（{slowerThanWalkMinutes} 分）慢</p>}
      <p>{representative.segments.map(segmentSummary).join(' → ')}</p>
      {results.window.basis === 'now' ?
        <p className="route-meta">{formatNowDepartures(results.window, representative.departures)}</p> : <>
          <p className="route-meta">{formatWeekdayQuery(results.window.date, results.window.timezone)}</p>
          <p className="route-meta">{formatWeekdayHeadway(option.departuresInWindow)}</p>
        </>}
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
      {noTransitResults(results.window).map(message => <p key={message}>{message}</p>)}
    </div>}
    {editable && candidate && labels && <ReplaceMetricsDialog labels={labels} cancel={() => setCandidate(undefined)}
      choose={choice => { setCandidate(undefined); save(candidate.option, candidate.variant, choice) }} />}
    <RouteSources />
  </section>
}

export function ConnectionPanel({ routes, leg, from, to, fallbackTimezone, editable, online, sketch }: {
  routes: Routes; leg: LegEntry; from: PlaceEntry; to: PlaceEntry; fallbackTimezone: string; editable: boolean; online: boolean;
  sketch: (option?: OptionEntry) => void;
}) {
  const options = routes.optionsFor(leg.id)
  const invalid = routes.invalidFor(leg.id)
  const primary = primaryOption(leg, options)
  const returnExists = routes.connections.some(item => item.id === legId(to.id, from.id))
  const results = routes.results
  const { lat, lng } = from
  const needsTimezone = options.some(option => option.queryBasis !== null)
  const [zone, setZone] = useState<{ lat: number; lng: number; fallback: string; timezone: string }>()
  useEffect(() => {
    if (!needsTimezone) return
    let active = true
    void placeTimezone({ lat, lng }, fallbackTimezone).then(timezone => {
      if (active) setZone({ lat, lng, fallback: fallbackTimezone, timezone })
    })
    return () => { active = false }
  }, [lat, lng, fallbackTimezone, needsTimezone])
  const timezone = zone?.lat === lat && zone.lng === lng && zone.fallback === fallbackTimezone ? zone.timezone : undefined
  const showDraft = !options.length || leg.draftKind !== 'straight'
  function queryButton(label: string, action: () => void) {
    return <button className={online ? undefined : 'needs-network'} disabled={routes.busy}
      onClick={action}>{routes.busy ? '查詢中' : label}</button>
  }

  return <section className="place-detail route-panel" aria-label="連線面板">
    <header><h2>{from.name} → {to.name}</h2><button onClick={() => routes.open(undefined)}>關閉連線</button></header>
    {routeNeedsRefresh(leg, options, from, to) && <p className="route-warning">{relocationHint}</p>}
    {showDraft && <div className="buttons">
      <span>{leg.draftKind === 'walk' && '🚶 '}{draftLabel(leg, from, to)}
        {leg.draftDistanceM !== null && ' · ' + routeMetrics(null, leg.draftDistanceM)}</span>
      {editable && <>
        {leg.draftKind === 'walk' && !options.some(option => option.kind === 'walk') &&
          <button onClick={() => routes.confirmWalk(leg)}>確認步行</button>}
        {queryButton(leg.draftKind === 'pending' ? '查詢' : '重新查詢步行', () => routes.queryDraft(leg))}
      </>}
    </div>}
    {editable && <div className="buttons">
      {!showDraft && queryButton('重新查詢步行', () => routes.queryDraft(leg))}
      {queryButton('查詢大眾運輸', () => routes.query(leg, 'weekdayDaytime'))}
      {queryButton('現在出發', () => routes.query(leg, 'now'))}
      <button onClick={() => sketch()}>手動描線</button>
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
            {' '}{optionMetrics(option)}{selected && <small>主要方案</small>}</h3>
          {option.kind !== 'manual' && option.timeSource === 'manual' && <p className="route-meta">手動修正</p>}
          {option.kind === 'manual' && option.timeSource !== 'manual' && <p className="route-meta">手動方案</p>}
          {option.kind === 'walk' && option.routeEdited && <p className="route-meta">手動修改</p>}
          {timezone && basis === 'weekdayDaytime' && option.queryDate &&
            <p className="route-meta">{formatWeekdayQuery(option.queryDate, timezone)}</p>}
          {timezone && basis === 'now' && option.fetchedAt &&
            <p className="route-meta">{formatNowQuery(option.fetchedAt.toDate(), timezone)}</p>}
          {basis && option.departuresInWindow !== null && <p className="route-meta">{basis === 'weekdayDaytime' ?
            formatWeekdayHeadway(option.departuresInWindow) : `此時段 ${option.departuresInWindow} 班`}</p>}
          <ol className="route-segments">
            {option.segments.map((segment, i) => {
              const manual = option.kind === 'manual' ? manualSegmentLabels(option, i, from.name, to.name) : undefined
              return <li key={i}>
                <strong>{manual?.title ?? segmentSummary(segment)}</strong>
                <span>{[manual?.endpoints ?? segmentEndpoints(segment.fromName, segment.toName),
                  segment.platform && '月台／站位 ' + segment.platform,
                  segment.stops !== null && segment.stops + ' 站'].filter(Boolean).join(' · ')}</span>
              </li>
            })}
          </ol>
          <OptionNote option={option} editable={editable} save={note => routes.saveDetails(option, { note })} />
          <OptionDetailsEditor option={option} editable={editable} save={fields => routes.saveDetails(option, fields)} />
          {editable && <div className="buttons">
            {!selected && <button onClick={() => routes.choosePrimary(leg, option)}>設為主要方案</button>}
            {basis && queryButton('重新查詢', () => routes.query(leg, basis, option.id))}
            {option.kind !== 'transit' && <button onClick={() => sketch(option)}>修改路線</button>}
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
    {results && <TransitResults key={results.fetchedAt.toMillis()} results={results} editable={editable}
      replacing={options.find(option => option.id === results.replaceId)}
      close={() => routes.open(leg.id)} toggle={routes.toggleOtherResults} toggleVariants={routes.toggleVariants}
      save={(option, variant, choice) => routes.saveResult(leg, option, variant, choice)} />}
    {editable && <button className="route-delete" onClick={() => {
      if (window.confirm('確定刪除這條連線及全部方案？')) routes.removeLeg(leg)
    }}>刪除連線</button>}
    <RouteSources />
  </section>
}
