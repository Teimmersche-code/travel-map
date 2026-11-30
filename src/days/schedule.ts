import type { Day } from '../model/index.ts'

export type DayEntry = Day & { id: string }
export const dayColors = ['#a8283f', '#bb521c', '#916500', '#60751e', '#267349', '#087b76',
  '#186a96', '#344eb2', '#6f469c', '#a23982', '#76533a', '#475b6b']

export function sortedDays(days: DayEntry[]) {
  return [...days].sort((a, b) => {
    if (a.date && b.date) return a.date.localeCompare(b.date) || a.order - b.order || a.id.localeCompare(b.id)
    if (a.date || b.date) return a.date ? -1 : 1
    return a.order - b.order || a.id.localeCompare(b.id)
  })
}

export function duplicateDates(days: DayEntry[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const { date } of days) {
    if (!date) continue
    if (seen.has(date)) duplicates.add(date)
    seen.add(date)
  }
  return duplicates
}

export function occupants(days: DayEntry[], date: string | null, except?: string) {
  return date ? days.filter(day => day.id !== except && day.date === date) : []
}

export function dayLabel(day: DayEntry) {
  if (!day.date) return day.title
  const date = new Date(day.date + 'T00:00:00Z')
  const weekday = '日一二三四五六'[date.getUTCDay()]
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${weekday}）${day.title}`
}
