export type PersonalProfile = { name: string; avatar?: string }

type TripMembers = {
  status: string
  memberUids: string[]
  memberNames: Record<string, string>
  memberAvatars?: Record<string, string>
}

export function profileCopyChanges(uid: string, trip?: TripMembers, profile?: PersonalProfile | null) {
  if (!profile || trip?.status !== 'active' || !trip.memberUids.includes(uid)) return
  const changes: Partial<PersonalProfile> = {}
  if (trip.memberNames[uid] !== profile.name) changes.name = profile.name
  if (profile.avatar && trip.memberAvatars?.[uid] !== profile.avatar) changes.avatar = profile.avatar
  return changes.name || changes.avatar ? changes : undefined
}
