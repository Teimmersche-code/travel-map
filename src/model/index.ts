import type { Bytes, Timestamp } from 'firebase/firestore'
import type { LineString } from 'geojson'

export type MemberAuth = 'google' | 'code'
export interface Region {
  name: string
  bbox: [west: number, south: number, east: number, north: number]
  file: string
  sizeBytes: number
  builtAt: string
}
export interface Trip {
  name: string
  startDate: string | null
  endDate: string | null
  timezone: string
  ownerUid: string
  memberUids: string[]
  memberNames: Record<string, string>
  memberAuth: Record<string, MemberAuth>
  memberLastSeen: Record<string, Timestamp>
  lastJoinCode: string | null
  offlineRegions: Region[]
  status: 'active' | 'archived'
  archivedAt: Timestamp | null
  photosPurged: boolean
  createdAt: Timestamp
  updatedAt: Timestamp
}
export interface Invite {
  createdAt: Timestamp
  expiresAt: Timestamp
  createdBy: string
}
export interface Day {
  date: string | null
  title: string
  color: string
  order: number
}
export interface Place {
  name: string
  lat: number
  lng: number
  category: 'sight' | 'food' | 'cafe' | 'shop' | 'lodging' | 'station' | 'other'
  dayId: string | null
  order: number
  plannedTime: string | null
  stayMinutes: number | null
  note: string
  hours: string
  price: string
  links: { label: string, url: string }[]
  checkInDate: string | null
  checkOutDate: string | null
  updatedAt: Timestamp
  updatedBy: string
}
export interface Photo {
  data: Bytes
  width: number
  height: number
  caption: string
  order: number
  createdAt: Timestamp
  createdBy: string
}
export interface Segment {
  mode: 'walk' | 'tram' | 'bus' | 'metro' | 'train' | 'other'
  line: string | null
  headsign: string | null
  fromName: string | null
  toName: string | null
  durationMin: number
  distanceM: number | null
  geometry: LineString
}
export interface Leg {
  dayId: string
  fromPlaceId: string
  toPlaceId: string
  mode: 'walk' | 'transit' | 'taxi' | 'other'
  durationMin: number | null
  distanceM: number | null
  distanceKind: 'route' | 'straight' | null
  segments: Segment[]
  geometry: LineString | null
  routeSource: 'transitous' | 'manual'
  routeFetchedAt: Timestamp | null
  routeQueryTime: string | null
  queryDayType: 'weekday' | 'saturday' | 'sunday' | null
  timeSource: 'transitous' | 'google' | 'manual'
  googleMapsUrl: string | null
  note: string
  updatedAt: Timestamp
  updatedBy: string
}
