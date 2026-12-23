export function inviteMembership({ signedIn, fromServer, listed, offline, timedOut, submitting }: {
  signedIn: boolean
  fromServer: boolean
  listed: boolean
  offline: boolean
  timedOut: boolean
  submitting: boolean
}) {
  if (!signedIn || submitting) return 'form'
  if (!fromServer && !offline && !timedOut) return 'checking'
  return listed ? 'member' : 'form'
}
