export const heading = '【GuideMap 貼上格式 測試版】'
export const format = `${heading}
類型：票券
名稱：範例博物館
票價：20 EUR
怎麼買：官網預約時段
來源：https://example.com
---
類型：住宿
名稱：範例飯店
票價：120 EUR
來源：https://example.com`

const fields = new Set(['類型', '名稱', '票價', '怎麼買', '來源'])

export function parsePaste(text) {
  const entries = []
  const unknown = []
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (lines[0] !== heading) return { entries, unknown: ['缺少格式標題', ...lines] }

  let record = new Map()
  let original = []
  function finish() {
    if (record.get('類型') && record.get('名稱')) entries.push(record)
    else if (original.length) unknown.push(...original)
    record = new Map()
    original = []
  }

  for (const line of lines.slice(1)) {
    if (line === '---') {
      finish()
      continue
    }
    const match = /^([^:：]+)[:：](.*)$/.exec(line)
    const name = match?.[1].trim()
    const value = match?.[2].trim()
    if (!fields.has(name) || !value || record.has(name)) {
      unknown.push(line)
      continue
    }
    original.push(line)
    record.set(name, value)
  }
  finish()
  return { entries, unknown }
}

export function sourceURL(value) {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol)) return url.href
  } catch {
    return null
  }
  return null
}
