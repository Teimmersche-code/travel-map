import type { User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { onSnapshot, type DocumentSnapshot } from 'firebase/firestore'
import { watchQuery, watchSnapshots } from '../firebase/subscriptions'
import { memberTrips, profileRef, readTrip, trips, type TripEntry } from './data'
import type { PersonalProfile } from './profile-copy'
import { dateInputValue } from '../ui/date-label'
import { retainPreparations } from '../offline/preparation-record'

import { chosenPortrait, defaultAvatar, tripAvatars } from './portraits'

export function sortMemberTrips(rows: readonly TripEntry[], today = dateInputValue(new Date())) {
  function group(trip: TripEntry) {
    const end = trip.endDate ?? trip.startDate
    return !end ? 2 : end < today ? 1 : 0
  }
  return [...rows].sort((a, b) => group(a) - group(b)
    || (a.startDate ?? a.endDate ?? '').localeCompare(b.startDate ?? b.endDate ?? '') || a.name.localeCompare(b.name, 'zh-Hant'))
}

export function usePersonalProfile(uid?: string) {
  const [snapshot, setSnapshot] = useState<{ uid: string; data: PersonalProfile | null; fromServer: boolean }>()
  useEffect(() => {
    setSnapshot(undefined)
    if (!uid) return
    const ref = profileRef(uid)
    return watchSnapshots<DocumentSnapshot>(ref.path, (next, fail) =>
      onSnapshot(ref, { includeMetadataChanges: true }, next, fail), snap => {
      const fromServer = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites
      if (!snap.exists() && !fromServer) return
      setSnapshot({ uid, data: snap.exists() ? snap.data() as PersonalProfile : null, fromServer })
    }, retrying => {
      if (retrying) setSnapshot(current => current && { ...current, fromServer: false })
    })
  }, [uid])
  return snapshot?.uid === uid ? snapshot : undefined
}

export function myProfile(user: User, rows: readonly TripEntry[] = [], personal?: PersonalProfile | null) {
  const sorted = sortMemberTrips(rows)
  const trip = sorted.find(item => item.status === 'active') ?? sorted[0]
  const name = personal?.name ?? trip?.memberNames[user.uid] ?? (user.isAnonymous ? '訪客' : user.displayName?.trim() || '擁有者')
  const chosen = chosenPortrait(personal ? personal.avatar : trip?.memberAvatars?.[user.uid])
  const avatar = chosen ?? (trip && tripAvatars({ ...trip, memberAvatars: {
    ...trip.memberAvatars, [user.uid]: '',
  } }).get(user.uid)) ?? defaultAvatar(user.uid)
  return { name, avatar, chosen: chosen?.code }
}

export function useMemberTrips(uid?: string) {
  const [snapshot, setSnapshot] = useState<{ uid: string; rows: TripEntry[]; fromCache: boolean }>()
  const [error, setError] = useState(false)
  useEffect(() => {
    setSnapshot(undefined)
    if (!uid) return
    return watchQuery(memberTrips(uid), trips.path, snapshot => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        retainPreparations(uid, snapshot.docs.map(doc => doc.id))
      }
      setSnapshot({ uid, rows: snapshot.docs.map(doc => readTrip(doc.id, doc.data())), fromCache: snapshot.metadata.fromCache })
    }, setError)
  }, [uid])
  const current = snapshot?.uid === uid ? snapshot : undefined
  return { rows: current?.rows, error, fromServer: current?.fromCache === false }
}
