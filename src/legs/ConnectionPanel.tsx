import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Segment } from '../model'
import type { PlaceEntry } from '../places/data'
import { legId, type LegEntry, type OptionEntry } from './data'
import { DEFAULT_VISIBLE_TRANSIT_OPTIONS, formatNowDepartures, formatNowQuery, formatWeekdayHeadway,
  formatWeekdayQuery, noTransitResults,
  type TransitOption, type TransitVariant } from './journeys'
import { placeTimezone } from './place-timezone'
import { OptionDetails, OptionDetailsEditor, type OptionEditorKind } from './OptionDetailsEditor'
import { replacementPrompt, type ReplacementChoice } from './route-replacement'
import { draftLabel, manualSegmentLabels, modeIcons, modeLabels, optionSummary, optionLetter, optionMode, primaryOption,
  relocationHint, routeDuration, routeMetrics, routeNeedsRefresh, segmentEndpoints } from './route-view'
import type { Routes } from './useRoutes'
import { ActionButton, FormTopBar, GroupCard, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { useFormDismiss, useFormExit } from '../ui/form-dismiss'

function segmentSummary(segment: Segment) {
  return [segment.line || modeLabels[segment.mode], segment.headsign && '往 ' + segment.headsign,
    routeDuration(segment.durationMin)].filter(Boolean).join(' ')
}

export function RouteSources() {
  return <div className="route-sources">
    <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">路線：Transitous</a>
    <a href="https://github.com/Teimmersche-code/travel-map" target="_blank" rel="noreferrer">原始碼與聯絡方式</a>
    <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a>
    <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
  </div>
}

function OptionNote({ option, close, save }: { option: OptionEntry; close: () => void; save: (note: string) => void }) {
  const [edit, setEdit] = useState(option.note)
  const dismiss = useFormDismiss(edit)
  return <><form onSubmit={event => { event.preventDefault(); save(edit); close() }}>
    <FormTopBar title="方案備註" cancel={() => dismiss.request(close)} submit="儲存" />
    <GroupCard rows><label className="ui-field-row"><textarea aria-label="方案備註" placeholder="方案備註" rows={3}
      maxLength={5000} value={edit} onChange={event => setEdit(event.target.value)} /></label></GroupCard>
  </form>{dismiss.confirmation}</>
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

function TransitResults({ results, replacing, editable, toggle, toggleVariants, save }: {
  results: NonNullable<Routes['results']>; replacing?: OptionEntry; editable: boolean;
  toggle: () => void; toggleVariants: (key: string) => void;
  save: (option: TransitOption, variant: TransitVariant, choice?: ReplacementChoice) => void;
}) {
  const resultId = useId()
  const [candidate, setCandidate] = useState<{ option: TransitOption; variant: TransitVariant }>()
  const labels = candidate && replacing && replacementPrompt(replacing, candidate.variant)
  function saveButton(option: TransitOption, variant: TransitVariant) {
    if (editable && results.saved?.has(variant)) return <ActionButton variant="small" className="route-saved" disabled>已儲存 ✓</ActionButton>
    return editable && <ActionButton variant="small" disabled={!!results.replaceId && !replacing} onClick={() => {
      if (replacing && replacementPrompt(replacing, variant)) setCandidate({ option, variant })
      else save(option, variant)
    }}>
      {results.replaceId ? '取代方案' : '儲存'}</ActionButton>
  }

  function row({ option, showVariants, slowerThanWalkMinutes }: typeof results.visibleOptions[number], index: number) {
    const { representative, variants } = option
    const variantId = `${resultId}-variants-${index}`
    const main = representative.segments[representative.mainSegmentIndex]
    return <li key={option.key}>
      <div className="inline-item"><strong>{main?.line || (main && modeLabels[main.mode])} · {routeDuration(representative.durationMin)}</strong>
        {saveButton(option, representative)}</div>
      <p className="route-meta">轉乘 {representative.transfers} 次 · {routeMetrics(null, representative.distanceM)}
        {slowerThanWalkMinutes !== null && <span className="route-slower">比步行（{slowerThanWalkMinutes} 分）慢</span>}</p>
      <p className="route-meta">{results.window.basis === 'now' ? representative.segments.map(segmentSummary).join(' → ') :
        formatWeekdayHeadway(option.departuresInWindow)}</p>
      {results.window.basis === 'now' && <p className="route-departures">{formatNowDepartures(results.window, representative.departures, false)}</p>}
      <div className="buttons">
        {variants.length > 0 && <button aria-expanded={showVariants} aria-controls={variantId} onClick={() => toggleVariants(option.key)}>
          {showVariants ? '收合其他接駁方式' : `其他接駁方式 ${variants.length} 種`}
        </button>}
      </div>
      {variants.length > 0 && <ol id={variantId} className="route-options route-variants" hidden={!showVariants}>
        {showVariants && variants.map((variant, index) => <li key={index}>
          <strong>{routeDuration(variant.durationMin)}</strong>
          <p>{variant.segments.map(segmentSummary).join(' → ')}</p>
          {results.window.basis === 'now' && <p className="route-departures">{formatNowDepartures(results.window, variant.departures, false)}</p>}
          {saveButton(option, variant)}
        </li>)}
      </ol>}
    </li>
  }
  return <section className="route-results" aria-label="大眾運輸查詢結果">
    {results.visibleOptions.length > 0 && <p className="route-meta">{results.window.basis === 'now'
      ? formatNowQuery(results.window.start, results.window.timezone) : formatWeekdayQuery(results.window.date, results.window.timezone)}</p>}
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
  </section>
}

export function ConnectionPanel({ routes, leg, from, to, fallbackTimezone, editable, online, sketch, close, backLabel, tip }: {
  routes: Routes; leg: LegEntry; from: PlaceEntry; to: PlaceEntry; fallbackTimezone: string; editable: boolean; online: boolean;
  sketch: (option?: OptionEntry) => void;
  close: () => void; backLabel: string; tip?: ReactNode;
}) {
  const options = routes.optionsFor(leg.id)
  const invalid = routes.invalidFor(leg.id)
  const primary = primaryOption(leg, options)
  const returnExists = routes.connections.some(item => item.id === legId(to.id, from.id))
  const results = routes.results
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [editor, setEditor] = useState<{ id: string; kind: OptionEditorKind | 'note' }>()
  const requestExit = useFormExit()
  const leaveEditor = (action: () => void) => requestExit(() => { setEditor(undefined); action() })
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
    return <ActionButton variant={label === '查詢大眾運輸' ? 'primary' : 'secondary'} className={online ? undefined : 'needs-network'}
      disabled={routes.busy} aria-disabled={!online} onClick={action}>{routes.busy ? '查詢中' : label}{!online && <small>需要網路</small>}</ActionButton>
  }

  if (results) return <TransitResults key={results.fetchedAt.toMillis()} results={results} editable={editable}
    replacing={options.find(option => option.id === results.replaceId)} toggle={routes.toggleOtherResults} toggleVariants={routes.toggleVariants}
    save={(option, variant, choice) => routes.saveResult(leg, option, variant, choice)} />

  return <section className="place-detail route-panel" aria-label="連線面板">
    <TopBar leading={<ActionButton variant="icon" aria-label={backLabel} onClick={() => leaveEditor(close)}><Icon name="back" /></ActionButton>}
      title={<h2>{from.name} → {to.name}</h2>} actions={editable && <MoreMenu label="連線操作">
        {!returnExists && <button disabled={routes.busy} onClick={() => leaveEditor(() => routes.returnTrip(leg))}>建立回程</button>}
        {queryButton('重新查詢步行', () => routes.queryDraft(leg))}
        <button className="danger" onClick={() => leaveEditor(() => {
          if (window.confirm('確定刪除這條連線及全部方案？')) routes.removeLeg(leg)
        })}>刪除連線</button>
      </MoreMenu>} />
    {tip}
    {routeNeedsRefresh(leg, options, from, to) && <WarningLine>{relocationHint}</WarningLine>}
    {showDraft && <div className="inline-item route-meta">
      <span>{leg.draftKind === 'walk' && '🚶 '}{draftLabel(leg, from, to)}
        {leg.draftDistanceM !== null && ' · ' + routeMetrics(null, leg.draftDistanceM)}</span>
      {editable && <>
        {leg.draftKind === 'walk' && !options.some(option => option.kind === 'walk') &&
          <button onClick={() => routes.confirmWalk(leg)}>確認步行</button>}
        {leg.draftKind === 'pending' && queryButton('查詢', () => routes.queryDraft(leg))}
      </>}
    </div>}
    {!!options.length && <ol className="route-options">
      {options.map((option, index) => {
        const mode = optionMode(option)
        const selected = primary?.id === option.id
        const isOpen = expanded[option.id] ?? selected
        const basis = option.queryBasis
        const openEditor = (kind: OptionEditorKind | 'note') => {
          if (editor?.id === option.id && editor.kind === kind) return
          requestExit(() => {
            setExpanded(current => ({ ...current, [option.id]: true }))
            setEditor({ id: option.id, kind })
          })
        }
        return <li key={option.id}>
          <div className="inline-item"><button className="route-option-toggle" aria-expanded={isOpen}
            onClick={() => {
              const toggle = () => setExpanded(current => ({ ...current, [option.id]: !isOpen }))
              if (isOpen && editor?.id === option.id) leaveEditor(toggle)
              else toggle()
            }}>
            <span aria-label={modeLabels[mode]}>{modeIcons[mode]}</span> {optionSummary(option)}
            {option.timeSource !== 'transitous' && <small>{option.timeSource === 'google' ? 'Google' : '手動'}</small>}
            {selected && <small className="route-primary-badge">主要</small>}
          </button>{editable && <MoreMenu label={`方案 ${optionLetter(index)} 操作`} inline>
            {!selected && <button onClick={() => { setExpanded(current => ({ ...current, [option.id]: true })); routes.choosePrimary(leg, option) }}>設為主要</button>}
            {option.kind !== 'transit' && <button onClick={() => leaveEditor(() => sketch(option))}>修改路線</button>}
            {basis && queryButton('重新查詢', () => leaveEditor(() => routes.query(leg, basis, option.id)))}
            <button onClick={() => openEditor('manual')}>手動修正</button>
            <button onClick={() => openEditor('google')}>Google 數值</button>
            <button onClick={() => openEditor('details')}>票價與連結</button>
            <button onClick={() => openEditor('note')}>備註</button>
            <button className="danger" onClick={() => leaveEditor(() => {
              if (window.confirm(`確定刪除方案 ${optionLetter(index)}？`)) routes.removeOptions(leg, [option.id])
            })}>刪除方案</button>
          </MoreMenu>}</div>
          {isOpen && <>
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
          {option.note && <p className="place-note">{option.note}</p>}
          <OptionDetails option={option} />
          {editable && editor?.id === option.id && (editor.kind === 'note' ?
            <OptionNote option={option} close={() => setEditor(undefined)} save={note => routes.saveDetails(option, { note })} /> :
            <OptionDetailsEditor key={editor.kind} option={option} kind={editor.kind} close={() => setEditor(undefined)}
              save={fields => routes.saveDetails(option, fields)} />)}
          </>}
        </li>
      })}
    </ol>}
    {!!invalid.length && <div className="buttons">
      <p className="route-warning">{invalid.length} 個方案格式錯誤</p>
      {editable && <button onClick={() => {
        if (window.confirm(`確定刪除這 ${invalid.length} 個格式錯誤的方案？`)) routes.removeOptions(leg, invalid.map(item => item.id))
      }}>刪除格式錯誤的方案</button>}
    </div>}
    <div className="buttons route-actions">
      {editable && queryButton('查詢大眾運輸', () => leaveEditor(() => routes.query(leg, 'weekdayDaytime')))}
      {queryButton('現在出發', () => leaveEditor(() => routes.query(leg, 'now')))}
      {editable && <ActionButton onClick={() => leaveEditor(() => sketch())}>手動描線</ActionButton>}
    </div>
  </section>
}
