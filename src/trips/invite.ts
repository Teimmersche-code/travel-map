export interface Invitation { tripId: string, code: string }
const origin = 'https://travel-map-ba5ce.web.app'
export const inviteText = ({ tripId, code }: Invitation) => tripId + '/' + code
export const inviteLink = (invitation: Invitation) => origin + '/join/' + inviteText(invitation)
export function parseInvitation(input: string): Invitation | undefined {
  let value = input.trim()
  if (value.includes('://')) {
    try {
      const url = new URL(value)
      if (url.origin !== origin || !url.pathname.startsWith('/join/')) return
      value = url.pathname.slice(6)
    } catch { return }
  }
  const match = /^([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{22})$/.exec(value)
  if (match) return { tripId: match[1], code: match[2] }
}
export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
export function isAppleMobile(userAgent: string, maxTouchPoints: number) {
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
}

export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
}
