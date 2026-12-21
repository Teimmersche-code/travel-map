type DateRange = { min?: string | null; max?: string | null }

export function dateIsSelectable(date: string | null, { min, max }: DateRange) {
  return date === null || ((!min || date >= min) && (!max || date <= max))
}

export function isTripDate(date: string, start?: string | null, end?: string | null) {
  return !!(start && end && dateIsSelectable(date, { min: start, max: end }))
}
