import type { User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { watchQuery } from '../firebase/subscriptions'
import { memberTrips, readTrip, trips, type TripEntry } from './data'
import { dateInputValue } from '../ui/date-label'

export const avatarColors = ['#efe0bd', '#dbe4ea', '#dfe6d3', '#f0d9d1', '#e4ddec', '#e6e2da']
export const avatarNames = ['短髮', '長髮', '包頭', '眼鏡', '鴨舌帽', '鬍子', '毛帽', '光頭', '捲髮', '耳機', '馬尾', '太陽眼鏡']
export type Portrait = { person: number; color: number }

export function avatarCode({ person, color }: Portrait) {
  return `p${String(person + 1).padStart(2, '0')}-c${color + 1}`
}

function decode(code?: string): Portrait | undefined {
  const parsed = /^p(0[1-9]|1[0-2])-c([1-6])$/.exec(code ?? '')
  return parsed ? { person: Number(parsed[1]) - 1, color: Number(parsed[2]) - 1 } : undefined
}

function defaultAvatar(uid: string): Portrait {
  let hash = 2166136261
  for (const character of uid) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return { person: (hash >>> 0) % avatarNames.length, color: (hash >>> 8) % avatarColors.length }
}

export function tripAvatars(trip: TripEntry, own?: { uid: string; avatar: Portrait }) {
  const portraits = new Map<string, Portrait>()
  if (own) portraits.set(own.uid, own.avatar)
  for (const uid of trip.memberUids) {
    const chosen = decode(trip.memberAvatars?.[uid])
    if (chosen && !portraits.has(uid)) portraits.set(uid, chosen)
  }
  const used = new Set([...portraits.values()].map(avatar => avatar.color))
  for (const uid of trip.memberUids) {
    if (portraits.has(uid)) continue
    const portrait = defaultAvatar(uid)
    if (used.size < avatarColors.length) {
      while (used.has(portrait.color)) portrait.color = (portrait.color + 1) % avatarColors.length
    }
    portraits.set(uid, portrait)
    used.add(portrait.color)
  }
  return portraits
}

export function sortMemberTrips(rows: readonly TripEntry[], today = dateInputValue(new Date())) {
  function group(trip: TripEntry) {
    const end = trip.endDate ?? trip.startDate
    return !end ? 2 : end < today ? 1 : 0
  }
  return [...rows].sort((a, b) => group(a) - group(b)
    || (a.startDate ?? a.endDate ?? '').localeCompare(b.startDate ?? b.endDate ?? '') || a.name.localeCompare(b.name, 'zh-Hant'))
}

export function myProfile(user: User, rows: readonly TripEntry[] = []) {
  const sorted = sortMemberTrips(rows)
  const trip = sorted.find(item => item.status === 'active') ?? sorted[0]
  const name = trip?.memberNames[user.uid] ?? (user.isAnonymous ? '訪客' : user.displayName?.trim() || '擁有者')
  const chosen = decode(trip?.memberAvatars?.[user.uid])
  const avatar = trip ? tripAvatars(trip).get(user.uid) ?? defaultAvatar(user.uid) : defaultAvatar(user.uid)
  return { name, avatar, chosen: chosen && avatarCode(chosen) }
}

export function useMemberTrips(uid?: string) {
  const [rows, setRows] = useState<TripEntry[]>()
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!uid) return
    return watchQuery(memberTrips(uid), trips.path, snapshot => {
      setRows(snapshot.docs.map(doc => readTrip(doc.id, doc.data())))
    }, setError)
  }, [uid])
  return { rows, error }
}
