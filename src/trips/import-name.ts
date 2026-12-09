export const tripNameLimit = 100

export function defaultImportName(original: string) {
  const suffix = '（匯入）'
  const title = original.trim().slice(0, tripNameLimit - suffix.length).replace(/[\uD800-\uDBFF]$/, '')
  return title + suffix
}
