const weekdays = '日一二三四五六'
const localDate = new Intl.DateTimeFormat('sv-SE')

export function dateInputValue(date: Date) {
  return localDate.format(date)
}

export function formatDate(date: string | Date, includeYear = false) {
  const calendar = typeof date === 'string' ? date : dateInputValue(date)
  const [year, month, day] = calendar.split('-')
  const weekday = new Date(calendar + 'T00:00:00Z').getUTCDay()
  return (includeYear ? year + ' 年 ' : '') + `${Number(month)}/${Number(day)}（${weekdays[weekday]}）`
}

export function formatDateRange(start?: string | null, end?: string | null, includeYear = true) {
  if (!start && !end) return '日期未定'
  if (!start || !end || start === end) return formatDate((start || end)!, includeYear)
  return formatDate(start, includeYear) + (includeYear ? ' ～ ' : '～ ') +
    formatDate(end, includeYear && start.slice(0, 4) !== end.slice(0, 4))
}

export function formatDateTime(date: Date, seconds = false) {
  return formatDate(date) + ' ' + date.toLocaleTimeString('zh-TW', {
    hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, hourCycle: 'h23',
  })
}
