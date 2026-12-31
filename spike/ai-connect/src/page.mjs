import { parsePaste, sourceURL } from './format.mjs'

const byId = id => document.getElementById(id)
const input = byId('input')
const list = byId('entries')
const message = byId('message')

function updateCount() {
  const selected = list.querySelectorAll('input:checked').length
  byId('count').textContent = `讀到 ${list.childElementCount} 筆，已勾選 ${selected} 筆`
}

function preview(text) {
  const { entries, unknown } = parsePaste(text)
  message.textContent = ''
  list.replaceChildren()
  byId('original').textContent = text
  byId('unknown').hidden = !text.trim() || !unknown.length
  byId('lines').textContent = unknown.join('\n')
  for (const entry of entries) {
    const article = document.createElement('article')
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = true
    label.append(checkbox, `${entry.get('類型')} · ${entry.get('名稱')}`)
    article.append(label)
    for (const [field, value] of entry) {
      if (field === '名稱' || field === '類型') continue
      const row = document.createElement('p')
      row.textContent = field + '：'
      const href = field === '來源' && sourceURL(value)
      if (href) {
        const link = document.createElement('a')
        link.href = href
        link.rel = 'noreferrer'
        link.textContent = value
        row.append(link)
      } else row.textContent += value
      article.append(row)
    }
    list.append(article)
  }
  updateCount()
}

list.addEventListener('change', updateCount)
input.addEventListener('input', () => preview(input.value))
byId('paste').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText()
    input.value = text
    preview(text)
  } catch {
    message.textContent = '無法讀取剪貼簿，請使用旁邊的輸入框手動貼上。'
  }
})
