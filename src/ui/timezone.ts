import { dateInputValue } from './date-label.ts'

export const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export function timezoneName(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('zh-TW', { timeZone, timeZoneName: 'longGeneric' })
      .formatToParts().find(part => part.type === 'timeZoneName')?.value ?? timeZone
  } catch {
    try {
      return new Intl.DateTimeFormat('zh-TW', { timeZone, timeZoneName: 'long' })
        .formatToParts().find(part => part.type === 'timeZoneName')?.value ?? timeZone
    } catch { return timeZone }
  }
}

export function countryTimezones(country: string) {
  if (typeof Intl.Locale !== 'function') return []
  const locale = new Intl.Locale('und-' + country) as Intl.Locale & {
    getTimeZones?: () => string[] | undefined
    timeZones?: string[]
  }
  return locale.getTimeZones?.() ?? locale.timeZones ?? []
}

export function allTimezones() {
  return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : undefined
}

export function distinctTimezones(zones: readonly string[], names = new Set<string>()) {
  return zones.filter(zone => {
    const name = timezoneName(zone)
    if (names.has(name)) return false
    names.add(name)
    return true
  })
}

function clock(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
}

function clockMinutes(format: Intl.DateTimeFormat, date: number) {
  const parts = Object.fromEntries(format.formatToParts(date).map(part => [part.type, part.value]))
  return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`) / 60000
}

function differenceText(minutes: number, compare: boolean) {
  if (minutes === 0) return '與台灣相同'
  const absolute = Math.abs(minutes)
  const hours = Math.floor(absolute / 60)
  const remainder = absolute % 60
  return `${compare ? '比台灣' : ''}${minutes > 0 ? '快' : '慢'} ${hours ? hours + ' 小時' : ''}${hours && remainder ? ' ' : ''}${remainder ? remainder + ' 分' : ''}`
}

const dayLength = 86400000
const taipeiClock = clock('Asia/Taipei')

export function timezoneDifference(zone: string, start?: string | null, end?: string | null) {
  let format: Intl.DateTimeFormat
  try { format = clock(zone) } catch { return '' }
  const atNoon = (day: string) => Date.parse(day + 'T12:00:00Z')
  const first = atNoon(start || dateInputValue(new Date()))
  const difference = (date: number) => clockMinutes(format, date) - clockMinutes(taipeiClock, date)
  const initial = difference(first)
  let text = differenceText(initial, true)
  if (start && end) for (let date = first + dayLength, last = atNoon(end); date <= last; date += dayLength) {
    const next = difference(date)
    if (next !== initial) {
      const day = new Date(date)
      text += `（${day.getUTCMonth() + 1}/${day.getUTCDate()} 起${differenceText(next, false)}）`
      break
    }
  }
  return text
}
