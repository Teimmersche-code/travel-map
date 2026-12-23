import { Timestamp } from 'firebase/firestore'
import { estimateDeletionBytes } from '../firebase/delete-size.ts'
import { isValidSegments } from '../legs/segments.ts'
import type { Day, Leg, LegOption, Place, Trip } from '../model/index.ts'
import { normalizeRegions } from '../offline/regions.ts'
import { isCountryList } from './countries.ts'

type WithId<T> = T & { id: string }
type TripDetails = Pick<Trip, 'name' | 'startDate' | 'endDate' | 'timezone' | 'offlineRegions' | 'countries'>
type PlaceFields = Omit<Place, 'updatedAt' | 'updatedBy'>
type LegFields = Omit<Leg, 'updatedAt' | 'updatedBy' | 'draftFetchedAt'> & { draftFetchedAt: string | null }
type OptionFields = Omit<LegOption, 'updatedAt' | 'updatedBy' | 'fetchedAt' | 'createdAt'> & { fetchedAt: string | null; createdAt: string }

export type TripBackup = {
  format: 'travel-map-trip'; version: 1; exportedAt: string; trip: TripDetails;
  days: WithId<Day>[]; places: WithId<PlaceFields>[]; legs: WithId<LegFields>[]; legOptions: WithId<OptionFields>[];
}

type RecordValue = Record<string, unknown>
type Check = (value: unknown) => boolean
type Fields<T> = Record<keyof T, Check>
const isRecord = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const text = (limit: number, min = 0): Check => value => isString(value) && value.length >= min &&
  (value.length <= limit || (value.length <= limit * 2 && [...value].length <= limit))
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const nonnegative: Check = value => number(value) && value >= 0
const range = (min: number, max: number): Check => value => number(value) && value >= min && value <= max
const nullable = (check: Check): Check => value => value === null || check(value)
const oneOf = (...choices: string[]): Check => value => isString(value) && choices.includes(value)
const matches = (pattern: RegExp): Check => value => isString(value) && pattern.test(value)
const dateShape = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/
const clock = nullable(matches(/^([01][0-9]|2[0-3]):[0-5][0-9]$/))
const calendar = (value: unknown) => {
  if (!isString(value) || !dateShape.test(value) || value.startsWith('0000')) return false
  const utc = new Date(value + 'T00:00:00.000Z')
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === value
}
const isId = (value: unknown): value is string => isString(value) && !!value && value !== '.' && value !== '..' &&
  !value.includes('/') && !/^__.*__$/.test(value) && new TextEncoder().encode(value).length <= 1500

const isoPattern = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,9}))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

export function readBackupTimestamp(value: string) {
  const match = isoPattern.exec(value)
  if (!match || !calendar(match[1]) || !Number.isFinite(Date.parse(value))) return undefined
  const seconds = Math.floor(Date.parse(value) / 1000)
  if (seconds < -62_135_596_800 || seconds >= 253_402_300_800) return undefined
  return new Timestamp(seconds, Number((match[2] ?? '').padEnd(9, '0')))
}

const timestamp: Check = value => isString(value) && !!readBackupTimestamp(value)
const iso = ({ seconds, nanoseconds }: Timestamp) => new Date(seconds * 1000).toISOString().slice(0, 19)
  + '.' + String(nanoseconds).padStart(9, '0') + 'Z'

const tripFields = {
  name: text(100, 1), startDate: nullable(matches(dateShape)), endDate: nullable(matches(dateShape)),
  timezone: text(100, 1), offlineRegions: value => !!normalizeRegions(value), countries: isCountryList,
} satisfies Fields<TripDetails>
const dayFields = {
  date: nullable(calendar), title: text(100), color: matches(/^#[0-9a-fA-F]{6}$/), order: number,
} satisfies Fields<Day>
const placeFields = {
  name: text(200, 1), lat: range(-90, 90), lng: range(-180, 180),
  category: oneOf('sight', 'food', 'cafe', 'shop', 'lodging', 'station', 'other'), dayId: nullable(text(1500, 1)), order: number,
  plannedTime: clock, stayMinutes: nullable(nonnegative), note: text(5000), hours: text(1000), price: text(500),
  links: value => Array.isArray(value) && value.length <= 20 && value.every(link => isRecord(link) &&
    Object.keys(link).length === 2 && text(100)(link.label) && text(2048)(link.url) && matches(/^https?:\/\/[^\s]+$/)(link.url)),
  checkInDate: nullable(calendar), checkOutDate: nullable(calendar),
} satisfies Fields<PlaceFields>
const legFields = {
  fromPlaceId: isId, toPlaceId: isId, draftKind: oneOf('walk', 'straight', 'pending'),
  draftPolyline: nullable(text(20000, 1)), draftDurationMin: nullable(nonnegative), draftDistanceM: nullable(nonnegative),
  draftFetchedAt: nullable(timestamp), primaryOptionId: nullable(isId),
} satisfies Fields<LegFields>
const optionFields = {
  legId: isId, kind: oneOf('walk', 'transit', 'manual'), manualMode: nullable(oneOf('walk', 'transit', 'taxi', 'other')),
  segments: isValidSegments, durationMin: nullable(nonnegative), distanceM: nullable(nonnegative),
  timeSource: oneOf('transitous', 'google', 'manual'), routeEdited: value => typeof value === 'boolean',
  queryBasis: nullable(oneOf('weekdayDaytime', 'now')), queryDate: nullable(calendar),
  departuresInWindow: nullable(nonnegative), fetchedAt: nullable(timestamp), lastDeparture: clock,
  lastDepartureDate: nullable(calendar), fare: text(200), googleMapsUrl: nullable(value => text(2048)(value) &&
    matches(/^https?:\/\/[^\s/?#]+[^\s]*$/)(value)), note: text(5000), createdAt: timestamp,
} satisfies Fields<OptionFields>

function invalid(path: string, reason = '欄位格式或長度不符'): never {
  throw new Error(path + ' · ' + reason)
}

function validateFields<T>(value: unknown, fields: Fields<T>, path: string): T {
  if (!isRecord(value)) invalid(path, '應為物件')
  for (const [key, check] of Object.entries<Check>(fields)) {
    if (!Object.hasOwn(value, key) || !check(value[key])) invalid(path + '.' + key)
  }
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) invalid(path + '.' + key, '不支援的欄位')
  return value as T
}

function validateRows<T>(value: unknown, fields: Fields<T>, path: string): WithId<T>[] {
  if (!Array.isArray(value)) invalid(path, '應為清單')
  const ids = new Set<string>()
  return value.map((row, index) => {
    const location = `${path}[${index}]`
    const item = validateFields<WithId<T>>(row, { ...fields, id: isId }, location)
    if (ids.has(item.id)) invalid(location + '.id', '文件 ID 重複')
    ids.add(item.id)
    return item
  })
}

const backupFields: Fields<TripBackup> = {
  format: value => value === 'travel-map-trip', version: value => value === 1, exportedAt: timestamp,
  trip: isRecord, days: Array.isArray, places: Array.isArray, legs: Array.isArray, legOptions: Array.isArray,
}

export function validateTripBackup(input: unknown) {
  const data = validateFields(input, backupFields, '匯入檔')
  const rawTrip = Object.hasOwn(data.trip, 'countries') ? data.trip : { ...data.trip, countries: [] }
  const trip = validateFields<TripDetails>(rawTrip, tripFields, 'trip')
  if (trip.startDate && trip.endDate && trip.startDate > trip.endDate) invalid('trip.endDate', '結束日期早於出發日期')
  const days = validateRows<Day>(data.days, dayFields, 'days')
  const dayIds = new Set(days.map(day => day.id))
  const places = validateRows<PlaceFields>(data.places, placeFields, 'places')
  const movedPlaces: string[] = []
  const normalizedPlaces = places.map((place, index) => {
    const path = `places[${index}]`
    if (place.category === 'lodging') {
      if (place.dayId !== null) invalid(path + '.dayId', '住宿地點使用入住及退房日期')
      if (place.checkOutDate && (!place.checkInDate || place.checkOutDate < place.checkInDate)) {
        invalid(path + '.checkOutDate', '退房日期須在入住日期當天或之後')
      }
    } else if (place.checkInDate !== null || place.checkOutDate !== null) invalid(path + '.checkInDate', '只有住宿地點使用入住及退房日期')
    if (!place.dayId || dayIds.has(place.dayId)) return place
    movedPlaces.push(place.name)
    return { ...place, dayId: null }
  })
  const placeIds = new Set(places.map(place => place.id))
  const legs = validateRows<LegFields>(data.legs, legFields, 'legs')
  const legIds = new Set(legs.map(leg => leg.id))
  for (const [index, leg] of legs.entries()) {
    const path = `legs[${index}]`
    if (!placeIds.has(leg.fromPlaceId)) invalid(path + '.fromPlaceId', '找不到出發地點')
    if (!placeIds.has(leg.toPlaceId) || leg.fromPlaceId === leg.toPlaceId) invalid(path + '.toPlaceId', '目的地須為另一個已存在的地點')
    if (leg.id !== leg.fromPlaceId + '_' + leg.toPlaceId) invalid(path + '.id', '連線 ID 與兩端地點不符')
    const hasDraft = leg.draftPolyline !== null && leg.draftDurationMin !== null && leg.draftDistanceM !== null
    const emptyDraft = leg.draftPolyline === null && leg.draftDurationMin === null && leg.draftDistanceM === null
    if (leg.draftKind === 'walk' ? !hasDraft : !emptyDraft) invalid(path + '.draftKind', '步行草稿與類型不一致')
  }
  const legOptions = validateRows<OptionFields>(data.legOptions, optionFields, 'legOptions')
  for (const [index, option] of legOptions.entries()) {
    const path = `legOptions[${index}]`
    if (!legIds.has(option.legId)) invalid(path + '.legId', '找不到所屬連線')
    if (option.kind !== 'manual' && option.manualMode !== null) invalid(path + '.manualMode', '只有手動方案可指定此欄位')
    const { id: _id, ...fields } = option
    if (estimateDeletionBytes([{ path: 'trips/' + 'x'.repeat(20) + '/legOptions/' + 'x'.repeat(20),
      data: { ...fields, legId: 'x'.repeat(41), createdAt: new Date(), fetchedAt: option.fetchedAt && new Date(),
        updatedAt: new Date(), updatedBy: 'x'.repeat(128) } }]) > 1024 ** 2) invalid(path, '超過 Firestore 文件大小上限')
  }
  const parentsByOption = new Map(legOptions.map(option => [option.id, option.legId]))
  for (const [index, leg] of legs.entries()) {
    if (leg.primaryOptionId && parentsByOption.get(leg.primaryOptionId) !== leg.id) {
      invalid(`legs[${index}].primaryOptionId`, '找不到這條連線的主要方案')
    }
  }
  const normalizedTrip = { ...trip, offlineRegions: normalizeRegions(trip.offlineRegions)! }
  return { backup: { ...data, trip: normalizedTrip, days, places: normalizedPlaces, legs, legOptions }, movedPlaces }
}

type TripRows = {
  trip: TripDetails;
  days: WithId<Day>[];
  places: WithId<Place>[];
  legs: WithId<Leg>[];
  legOptions: WithId<LegOption>[];
}

function pick<T>(value: T, fields: Fields<T>): T {
  return Object.fromEntries(Object.keys(fields).map(key => [key, value[key as keyof T]])) as T
}

function optionOrder(a: WithId<OptionFields>, b: WithId<OptionFields>) {
  const first = readBackupTimestamp(a.createdAt)!
  const second = readBackupTimestamp(b.createdAt)!
  return first.seconds - second.seconds || first.nanoseconds - second.nanoseconds || a.id.localeCompare(b.id)
}

export function makeTripBackup(rows: TripRows, exportedAt = new Date()): TripBackup {
  const offlineRegions = normalizeRegions(rows.trip.offlineRegions) ?? invalid('trip.offlineRegions')
  return {
    format: 'travel-map-trip', version: 1, exportedAt: exportedAt.toISOString(),
    trip: pick({ ...rows.trip, offlineRegions, countries: rows.trip.countries ?? [] }, tripFields),
    days: rows.days.map(({ id, ...fields }) => ({ id, ...pick(fields, dayFields) })),
    places: rows.places.map(place => ({ id: place.id, ...pick<PlaceFields>(place, placeFields) })),
    legs: rows.legs.map(leg => ({ id: leg.id, ...pick<LegFields>({
      ...leg, primaryOptionId: leg.primaryOptionId ?? null, draftFetchedAt: leg.draftFetchedAt && iso(leg.draftFetchedAt),
    }, legFields) })),
    legOptions: rows.legOptions.map(option => ({ id: option.id, ...pick<OptionFields>({
      ...option, fetchedAt: option.fetchedAt && iso(option.fetchedAt), createdAt: iso(option.createdAt),
    }, optionFields) })).sort(optionOrder),
  }
}

export function remapTripBackup(backup: TripBackup, newId: (kind: 'days' | 'places' | 'legOptions') => string) {
  const { days, places, legs, legOptions } = backup
  const daysIds = new Map(days.map(day => [day.id, newId('days')]))
  const placeIds = new Map(places.map(place => [place.id, newId('places')]))
  const optionIds = new Map(legOptions.map(option => [option.id, newId('legOptions')]))
  const legIds = new Map(legs.map(leg => [leg.id, placeIds.get(leg.fromPlaceId)! + '_' + placeIds.get(leg.toPlaceId)!]))
  return {
    trip: backup.trip,
    days: days.map(day => ({ ...day, id: daysIds.get(day.id)! })),
    places: places.map(place => ({ ...place, id: placeIds.get(place.id)!, dayId: place.dayId ? daysIds.get(place.dayId)! : null })),
    legs: legs.map(leg => ({
      ...leg, id: legIds.get(leg.id)!, fromPlaceId: placeIds.get(leg.fromPlaceId)!, toPlaceId: placeIds.get(leg.toPlaceId)!,
      primaryOptionId: leg.primaryOptionId ? optionIds.get(leg.primaryOptionId)! : null,
    })),
    legOptions: legOptions.slice().sort(optionOrder).map(option => ({
      ...option, id: optionIds.get(option.id)!, legId: legIds.get(option.legId)!,
    })),
  }
}

export function optionWriteBatches<T extends { legId: string }>(ordered: readonly T[], limit: number) {
  const byLeg = new Map<string, T[]>()
  for (const option of ordered) {
    const options = byLeg.get(option.legId) ?? []
    options.push(option)
    byLeg.set(option.legId, options)
  }
  const batches: T[][] = []
  while (byLeg.size) {
    const round: T[] = []
    for (const [legId, options] of byLeg) {
      round.push(options.shift()!)
      if (!options.length) byLeg.delete(legId)
    }
    for (let start = 0; start < round.length; start += limit) batches.push(round.slice(start, start + limit))
  }
  return batches
}
