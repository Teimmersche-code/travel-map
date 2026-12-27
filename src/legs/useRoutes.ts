import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Timestamp } from 'firebase/firestore'
import type { PlaceEntry } from '../places/data'
import type { LegOption, Segment } from '../model'
import { isDatabaseClosingError } from '../navigation'
import { useScreenSignal } from '../trips/ui'
import { offlineHint, useNetworkMessage } from '../trips/online'
import {
  addOption, deleteLeg, deleteOption, legId, replaceOption, saveLeg, setPrimary, updateDraft, updateOptionDetails, updateOptionRoute,
  watchLegs, watchOptions, type LegEntry, type OptionDetails, type OptionEntry, type Options,
} from './data'
import {
  DEFAULT_VISIBLE_TRANSIT_OPTIONS, markVariantSaved, queryWindow, rankTransitOptions, type QueryBasis, type QueryWindow,
  type TransitOption, type TransitVariant,
} from './journeys'
import { primaryOption } from './route-view'
import { replacementMetrics, type ReplacementChoice } from './route-replacement'
import { placeTimezone } from './place-timezone'
import { emptyDraft, routeQueryBusy, runRouteQuery, subscribeRouteQuery } from './transitous'

type Results = {
  legId: string; window: QueryWindow; options: TransitOption[]; fetchedAt: Timestamp; replaceId?: string;
  saved?: ReadonlySet<TransitVariant>; showOther?: boolean; expandedVariants?: ReadonlySet<string>;
}
const emptyOptions: Options = { valid: [], invalid: [] }

export function useRoutes(tripId: string, uid: string, timezone: string, places: readonly PlaceEntry[] | undefined) {
  const signal = useScreenSignal()
  const [legs, setLegs] = useState<LegEntry[]>()
  const [options, setOptions] = useState<Options>()
  const [pendingLegs, setPendingLegs] = useState(0)
  const [pendingOptions, setPendingOptions] = useState(0)
  const [pendingDeletes, setPendingDeletes] = useState(0)
  const [message, setMessage] = useNetworkMessage()
  const [legRetry, setLegRetry] = useState(false)
  const [optionRetry, setOptionRetry] = useState(false)
  const error = legRetry || optionRetry ? '連線與方案正在重新連線…' : ''
  const [openId, setOpenId] = useState<string>()
  const [start, setStart] = useState<PlaceEntry>()
  const [results, setResults] = useState<Results>()
  const openRef = useRef<string | undefined>(undefined)
  const creating = useRef(new Set<string>())
  const busy = useSyncExternalStore(subscribeRouteQuery, routeQueryBusy)
  const ready = !!legs && !!options
  const placeById = new Map(places?.map(place => [place.id, place]))
  const connections = (legs ?? []).filter(leg => placeById.has(leg.fromPlaceId) && placeById.has(leg.toPlaceId))
  const ids = new Set(connections.map(leg => leg.id))
  const allOptions = options ?? emptyOptions
  const validOptions = allOptions.valid.filter(option => ids.has(option.legId))
  const openLeg = connections.find(leg => leg.id === openId)
  let currentResults
  if (results && openLeg && results.legId === openLeg.id) {
    const ranked = rankTransitOptions(results.options, openLeg)
    const visibleOptions = (results.showOther ? ranked : ranked.slice(0, DEFAULT_VISIBLE_TRANSIT_OPTIONS))
      .map(row => ({ ...row, showVariants: results.expandedVariants?.has(row.option.key) ?? false }))
    currentResults = {
      saved: results.saved, window: results.window, legId: results.legId, fetchedAt: results.fetchedAt, replaceId: results.replaceId,
      showOther: results.showOther ?? false, expandedVariants: results.expandedVariants, visibleOptions,
      visiblePreviews: visibleOptions.flatMap(({ option, showVariants }) =>
        showVariants ? [option.representative, ...option.variants] : [option.representative]),
      otherCount: Math.max(0, ranked.length - DEFAULT_VISIBLE_TRANSIT_OPTIONS),
    }
  }

  useEffect(() => {
    const stopLegs = watchLegs(tripId, (items, pending) => { setLegs(items); setPendingLegs(pending) },
      setLegRetry)
    const stopOptions = watchOptions(tripId, (items, pending) => { setOptions(items); setPendingOptions(pending) },
      setOptionRetry)
    return () => { stopLegs(); stopOptions() }
  }, [tripId])

  function open(id: string | undefined) {
    openRef.current = id
    setOpenId(id)
    setStart(undefined)
    setResults(undefined)
    setMessage('')
  }

  function write(action: () => Promise<void>, failure = '無法儲存路線，請確認行程權限後重試。') {
    setMessage('')
    try { void action().catch(error => showFailure(error, failure)) }
    catch (error) { showFailure(error, error instanceof Error ? error.message : failure) }
  }

  function showFailure(error: unknown, message: string) {
    if (!signal.aborted && !isDatabaseClosingError(error)) setMessage(message)
  }

  function writeDeletion(count: number, action: () => Promise<void>, failure: string) {
    write(async () => {
      // Deleted documents disappear from query snapshots before the server acknowledges the write.
      setPendingDeletes(value => value + count)
      try { await action() }
      finally { if (!signal.aborted) setPendingDeletes(value => value - count) }
    }, failure)
  }

  function create(from: PlaceEntry, to: PlaceEntry, returnBasis?: QueryBasis) {
    if (from.id === to.id || !ready) return
    const id = legId(from.id, to.id)
    if (ids.has(id)) { open(id); return }
    if (routeQueryBusy() || creating.current.has(id)) return
    open(id)
    creating.current.add(id)
    const save = saveLeg(tripId, uid, from.id, to.id, emptyDraft('pending'))
    void save.catch(error => {
      if (openRef.current === id) showFailure(error, '無法建立連線，請確認行程權限後重試。')
    }).finally(() => creating.current.delete(id))
    if (!navigator.onLine) return
    void runRouteQuery(async ({ walking, transit }) => {
      const draft = await walking(from, to)
      signal.throwIfAborted()
      const update = updateDraft(tripId, uid, id, draft)
      void update.catch(error => {
        if (openRef.current === id) showFailure(error, '無法儲存步行草稿，請稍後重試。')
      })
      if (!returnBasis || !navigator.onLine) return
      const now = new Date()
      const window = queryWindow(returnBasis, await placeTimezone(from, timezone), now)
      signal.throwIfAborted()
      const options = await transit(from, to, window)
      if (!signal.aborted && openRef.current === id) setResults({ legId: id, window, options, fetchedAt: Timestamp.fromDate(now) })
    }, signal).catch(error => {
      if (openRef.current === id) showFailure(error, '無法查詢大眾運輸，請稍後重試。')
    })
  }

  function checkNetwork() {
    if (!navigator.onLine) { setMessage(offlineHint); return false }
    return !routeQueryBusy()
  }

  function query(leg: LegEntry, basis: QueryBasis, replaceId?: string) {
    const from = placeById.get(leg.fromPlaceId)
    const to = placeById.get(leg.toPlaceId)
    if (!from || !to || !checkNetwork()) return
    setMessage('')
    setResults(undefined)
    const now = new Date()
    void runRouteQuery(async ({ transit }) => {
      const window = queryWindow(basis, await placeTimezone(from, timezone), now)
      signal.throwIfAborted()
      const options = await transit(from, to, window)
      if (!signal.aborted && openRef.current === leg.id) setResults({ legId: leg.id, window, options, fetchedAt: Timestamp.fromDate(now), replaceId })
    }, signal).catch(error => {
      if (openRef.current === leg.id) showFailure(error, '無法查詢大眾運輸，請稍後重試。')
    })
  }

  function queryDraft(leg: LegEntry) {
    const from = placeById.get(leg.fromPlaceId)
    const to = placeById.get(leg.toPlaceId)
    if (!from || !to || !checkNetwork()) return
    setMessage('')
    void runRouteQuery(({ walking }) => walking(from, to), signal).then(draft => {
      signal.throwIfAborted()
      if (draft.draftKind === 'pending' && openRef.current === leg.id) setMessage('無法查詢步行路線，請稍後重試。')
      return updateDraft(tripId, uid, leg.id, draft)
    }).catch(error => showFailure(error, '無法儲存步行草稿，請稍後重試。'))
  }

  function optionsFor(id: string) { return validOptions.filter(option => option.legId === id) }

  function saveResult(leg: LegEntry, option: TransitOption, variant: TransitVariant, choice: ReplacementChoice = 'query') {
    if (results?.legId !== leg.id || results.saved?.has(variant)) return
    const { segments, durationMin, distanceM } = variant
    const fields = { segments, departuresInWindow: option.departuresInWindow,
      fetchedAt: results.fetchedAt, queryDate: results.window.date, queryBasis: results.window.basis }
    const replaceId = results.replaceId
    if (replaceId && !optionsFor(leg.id).some(item => item.id === replaceId)) return
    if (replaceId) {
      write(() => replaceOption(tripId, uid, replaceId, { ...fields, ...replacementMetrics(variant, choice) }))
      setResults(undefined)
      return
    }
    const markSaved = (saved: boolean) => setResults(current => current?.options === results.options
      ? { ...current, saved: markVariantSaved(current.saved, variant, saved) } : current)
    markSaved(true)
    write(async () => {
      try {
        await addOption(tripId, uid, leg.id, { ...fields, durationMin, distanceM, kind: 'transit' }, !optionsFor(leg.id).length)
      } catch (error) {
        if (!signal.aborted) markSaved(false)
        throw error
      }
    })
  }

  function toggleVariants(key: string) {
    setResults(current => {
      if (!current) return current
      const expandedVariants = new Set(current.expandedVariants)
      if (!expandedVariants.delete(key)) expandedVariants.add(key)
      return { ...current, expandedVariants }
    })
  }

  function confirmWalk(leg: LegEntry) {
    const existing = optionsFor(leg.id)
    if (leg.draftKind !== 'walk' || !leg.draftPolyline || existing.some(option => option.kind === 'walk')) return
    const segment: Segment = {
      mode: 'walk', line: null, headsign: null, fromName: null, toName: null, platform: null,
      stops: null, durationMin: leg.draftDurationMin, distanceM: leg.draftDistanceM, polyline: leg.draftPolyline,
    }
    write(() => addOption(tripId, uid, leg.id, { segments: [segment], durationMin: segment.durationMin, distanceM: segment.distanceM,
      kind: 'walk', queryBasis: null, queryDate: null, departuresInWindow: null, fetchedAt: leg.draftFetchedAt }, !existing.length))
  }

  function returnTrip(leg: LegEntry) {
    const from = placeById.get(leg.toPlaceId)
    const to = placeById.get(leg.fromPlaceId)
    const primary = primaryOption(leg, optionsFor(leg.id))
    if (from && to) create(from, to, primary?.kind === 'transit' ? primary.queryBasis ?? undefined : undefined)
  }

  function removeOptions(leg: LegEntry, ids: string[]) {
    const current = optionsFor(leg.id)
    const primary = primaryOption(leg, current)
    const removesPrimary = (leg.primaryOptionId != null && ids.includes(leg.primaryOptionId)) ||
      (primary && ids.includes(primary.id))
    const remaining = current.find(option => !ids.includes(option.id))
    writeDeletion(ids.length, () => deleteOption(tripId, uid, leg, ids, removesPrimary ? remaining?.id ?? null : undefined),
      '無法刪除方案，請稍後重試。')
  }

  return {
    busy, ready, message, error, pending: pendingLegs + pendingOptions + pendingDeletes, start, openId, openLeg, open, connections,
    results: currentResults,
    toggleOtherResults: () => setResults(current => current && { ...current, showOther: !current.showOther }),
    placeById, optionsFor, invalidFor: (id: string) => allOptions.invalid.filter(option => option.legId === id),
    begin: (place: PlaceEntry) => { open(undefined); setStart(place) },
    choose: (to: PlaceEntry) => { if (start) create(start, to) },
    queryDraft, query, confirmWalk, returnTrip, saveResult, toggleVariants, removeOptions,
    choosePrimary: (leg: LegEntry, option: OptionEntry) => write(() => setPrimary(tripId, uid, leg.id, option.id)),
    saveDetails: (option: OptionEntry, fields: OptionDetails) => {
      if (Object.keys(fields).length) write(() => updateOptionDetails(tripId, uid, option.id, fields))
    },
    saveManual: (leg: LegEntry, fields: Pick<LegOption, 'segments' | 'distanceM' | 'durationMin' | 'manualMode'>) =>
      write(() => addOption(tripId, uid, leg.id, {
        ...fields, kind: 'manual', timeSource: 'manual', queryBasis: null, queryDate: null, departuresInWindow: null, fetchedAt: null,
      }, !optionsFor(leg.id).length)),
    saveRouteEdit: (option: OptionEntry, fields: Pick<LegOption, 'segments' | 'distanceM'>) =>
      write(() => updateOptionRoute(tripId, uid, option.id, { ...fields, routeEdited: option.kind === 'walk' || option.routeEdited })),
    removeLeg: (leg: LegEntry) => {
      open(undefined)
      const removing = [...allOptions.valid, ...allOptions.invalid].filter(option => option.legId === leg.id)
      writeDeletion(1 + removing.length, () => deleteLeg(tripId, leg.id, removing), '無法刪除連線，請稍後重試。')
    },
  }
}

export type Routes = ReturnType<typeof useRoutes>
