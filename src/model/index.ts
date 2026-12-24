import type { Bytes, Timestamp } from 'firebase/firestore'

export type MemberAuth = 'google' | 'code'
export interface Region {
  name: string
  label?: string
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
  countries: string[]
  ownerUid: string
  memberUids: string[]
  memberNames: Record<string, string>
  memberAvatars?: Record<string, string>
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
  updatedAt: Timestamp
}
export const segmentModes = ['walk', 'tram', 'bus', 'metro', 'train', 'other'] as const
export interface Segment {
  mode: typeof segmentModes[number]
  line: string | null
  headsign: string | null
  fromName: string | null
  toName: string | null
  platform: string | null
  stops: number | null
  durationMin: number | null
  distanceM: number | null
  polyline: string
}
export interface Leg {
  fromPlaceId: string
  toPlaceId: string
  draftKind: 'walk' | 'straight' | 'pending'
  draftPolyline: string | null
  draftDurationMin: number | null
  draftDistanceM: number | null
  draftFetchedAt: Timestamp | null
  primaryOptionId?: string | null
  updatedAt: Timestamp
  updatedBy: string
}
export interface LegOption {
  legId: string
  kind: 'walk' | 'transit' | 'manual'
  manualMode: 'walk' | 'transit' | 'taxi' | 'other' | null
  segments: Segment[]
  durationMin: number | null
  distanceM: number | null
  timeSource: 'transitous' | 'google' | 'manual'
  routeEdited: boolean
  queryBasis: 'weekdayDaytime' | 'now' | null
  queryDate: string | null
  departuresInWindow: number | null
  fetchedAt: Timestamp | null
  lastDeparture: string | null
  lastDepartureDate: string | null
  fare: string
  googleMapsUrl: string | null
  note: string
  createdAt: Timestamp
  updatedAt: Timestamp
  updatedBy: string
}
