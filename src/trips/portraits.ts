import catalog from '../../public/avatars/avatars.json' with { type: 'json' }

export type Portrait = { code: string; name: string; bg: string }
export const portraits: readonly Portrait[] = catalog.portraits
const byCode = new Map(portraits.map(portrait => [portrait.code, portrait]))

export function chosenPortrait(code?: string) {
  const match = /^(p[0-9]{2})(?:-c[0-9])?$/.exec(code ?? '')
  return match ? byCode.get(match[1]) : undefined
}

export function defaultAvatar(uid: string, used: ReadonlySet<string> = new Set()) {
  let hash = 2166136261
  for (const character of uid) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  const start = (hash >>> 0) % portraits.length
  for (let offset = 0; offset < portraits.length; offset++) {
    const portrait = portraits[(start + offset) % portraits.length]
    if (!used.has(portrait.code)) return portrait
  }
  return portraits[start]
}

export function tripAvatars(trip: { memberUids: string[]; memberAvatars?: Record<string, string> },
  own?: { uid: string; avatar: Portrait }) {
  const assigned = new Map<string, Portrait>()
  if (own) assigned.set(own.uid, own.avatar)
  for (const uid of trip.memberUids) {
    const chosen = chosenPortrait(trip.memberAvatars?.[uid])
    if (chosen && !assigned.has(uid)) assigned.set(uid, chosen)
  }
  const used = new Set([...assigned.values()].map(portrait => portrait.code))
  for (const uid of trip.memberUids) {
    if (assigned.has(uid)) continue
    const avatar = defaultAvatar(uid, used)
    assigned.set(uid, avatar)
    used.add(avatar.code)
  }
  return assigned
}
