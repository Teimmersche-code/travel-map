export type InviteCode = { tripId: string, code: string }
const invitePattern = /^([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{22})$/

export function parseInviteCode(value: string): InviteCode | undefined {
  let text = value.trim()
  if (text.includes('://')) {
    try {
      const url = new URL(text)
      if (url.origin !== location.origin || !url.pathname.startsWith('/join/')) return
      text = url.pathname.slice('/join/'.length)
    } catch {
      return
    }
  }
  const match = invitePattern.exec(text)
  if (match) return { tripId: match[1], code: match[2] }
}

export function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function inviteText(invite: InviteCode) {
  return invite.tripId + '/' + invite.code
}

export function inviteLink(invite: InviteCode) {
  const url = new URL('/join/' + inviteText(invite), location.origin)
  if (['localhost', '127.0.0.1'].includes(location.hostname) &&
    new URLSearchParams(location.search).get('emulator') === '1') url.searchParams.set('emulator', '1')
  return url.href
}
