import { collection, getDocsFromCache, type QuerySnapshot } from 'firebase/firestore'
import type { Leg, LegOption, Place } from '../model'
import { tripRef } from '../trips/data'

export function prepareCollections(tripId: string) {
  const ref = tripRef(tripId)
  return {
    days: collection(ref, 'days'), places: collection(ref, 'places'),
    legs: collection(ref, 'legs'), options: collection(ref, 'legOptions'),
  }
}

export const planningPlaces = (snapshot: QuerySnapshot) => snapshot.docs.map(row => ({ ...row.data() as Place, id: row.id }))
export const planningLegs = (snapshot: QuerySnapshot) => snapshot.docs.map(row => ({ ...row.data() as Leg, id: row.id }))
export const planningOptions = (snapshot: QuerySnapshot) => snapshot.docs.map(row => row.data() as LegOption)

export async function cachedPlanning(tripId: string) {
  const { places, legs, options } = prepareCollections(tripId)
  const [p, l, o] = await Promise.all([places, legs, options].map(ref => getDocsFromCache(ref)))
  return { places: planningPlaces(p), legs: planningLegs(l), options: planningOptions(o) }
}

export type PlanningData = Awaited<ReturnType<typeof cachedPlanning>>
