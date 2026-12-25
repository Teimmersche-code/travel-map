// Builds the clean reading page from docs/manual.md. The output is not committed.
// Usage: node scripts/build-manual-page.mjs [output.html]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = readFileSync(new URL('../docs/manual.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const output = process.argv[2] ?? fileURLToPath(new URL('../dist-manual/index.html', import.meta.url))
const repo = 'https://github.com/Teimmersche-code/travel-map/blob/main/'

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const inline = text => escape(text)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) =>
    `<a href="${/^https?:/.test(url) ? url : repo + posix.join('docs', url)}">${label}</a>`)

function table(rows) {
  const cells = rows.map(row => row.trim().slice(1, -1).split('|').map(cell => inline(cell.trim())))
  const [head, , ...body] = cells
  // Two columns read as a term and its answer, which fits a phone without a table.
  if (head.length === 2) {
    return `<dl>${body.map(([term, answer]) => `<div class="row"><dt>${term}</dt><dd>${answer}</dd></div>`).join('')}</dl>`
  }
  return `<dl>${body.map(([term, ...rest]) => `<div class="row"><dt>${term}</dt>${rest.map((cell, index) =>
    `<dd><span class="label">${head[index + 1]}</span>${cell}</dd>`).join('')}</div>`).join('')}</dl>`
}

function list(lines) {
  let html = ''
  const open = []
  for (const line of lines) {
    const [, indent, marker, text] = /^(\s*)(-|\d+\.)\s+(.*)$/.exec(line)
    const depth = indent.length ? 2 : 1
    const tag = marker === '-' ? 'ul' : 'ol'
    while (open.length > depth) html += `</li></${open.pop()}>`
    if (open.length < depth) { html += `<${tag}>`; open.push(tag) } else html += '</li>'
    html += `<li>${inline(text)}`
  }
  while (open.length) html += `</li></${open.pop()}>`
  return html
}

function blocks(text) {
  return text.trim().split(/\n{2,}/).map(block => {
    const lines = block.split('\n')
    if (lines[0].startsWith('>')) return ''
    if (lines[0].startsWith('|')) return table(lines)
    if (/^(-|\d+\.)\s/.test(lines[0])) return list(lines)
    return `<p>${lines.map(inline).join('<br>')}</p>`
  }).join('')
}

const version = /適用版本：([^\n]+?)。/.exec(source)[1]
const chapters = source.split(/^## /m).slice(1).map((chapter, index) => {
  const title = chapter.slice(0, chapter.indexOf('\n')).replace(/^\d+\.\s*/, '')
  const topics = chapter.split(/^### /m).slice(1).map(topic => {
    const end = topic.indexOf('\n')
    return { title: topic.slice(0, end).trim(), html: blocks(topic.slice(end)) }
  })
  return { id: `c${index + 1}`, title, topics }
})
// Trouble first: this page is opened mostly when something goes wrong.
chapters.unshift(chapters.pop())

const page = `<!DOCTYPE html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GuideMap 使用手冊</title>
<meta name="claude:search" content="GuideMap 旅遊地圖 App 的使用手冊閱讀版。可搜尋畫面文字與操作，點條目展開步驟。內容包含故障排除、各功能操作、離線地圖與維護。米白底、白色條目清單，像一份可搜尋的 FAQ。">
<style>
:root{color-scheme:light dark;--bg:light-dark(#f4f3ef,#1b1a17);--card:light-dark(#fff,#262521);--ink:light-dark(#24231f,#f1efe8);--soft:light-dark(#6b675e,#b3aea2);--line:light-dark(#e2dfd6,#3a3832);--sand:light-dark(#efe0bd,#4a3f27)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:136px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 -apple-system,"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif;overflow-x:clip}
.wrap{max-width:720px;margin:0 auto;padding:0 16px}
a{color:inherit;text-underline-offset:3px}
code{font-size:.9em;background:var(--bg);padding:1px 5px;border-radius:4px;overflow-wrap:anywhere}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style></head><body>
<style>
header{padding:28px 0 16px}
h1{margin:0;font-size:32px;line-height:1.2}
header p{margin:6px 0 0;color:var(--soft);font-size:14px}
.find{position:sticky;top:0;z-index:2;background:var(--bg);padding:10px 0;border-bottom:1px solid var(--line)}
.find input{width:100%;height:48px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:inherit;font:inherit;padding:0 14px}
.find nav{display:flex;gap:8px;overflow-x:auto;padding-top:10px;scrollbar-width:none}
.find a{flex:none;min-height:44px;display:flex;align-items:center;padding:0 14px;border-radius:22px;background:var(--card);border:1px solid var(--line);text-decoration:none;font-size:15px}
</style>
<header><div class="wrap"><h1>GuideMap 使用手冊</h1><p>${escape(version)}</p></div></header>
<div class="find"><div class="wrap"><input id="q" type="search" aria-label="搜尋手冊" placeholder="搜尋畫面文字或操作，例：下載中斷" autocomplete="off">
<nav aria-label="章節">${chapters.map(({ id, title }) => `<a href="#${id}">${escape(title)}</a>`).join('')}</nav></div></div>
<style>
main{padding-bottom:64px}
h2{margin:32px 0 10px;font-size:22px;line-height:1.3}
.list{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
details+details{border-top:1px solid var(--line)}
summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:10px 16px;cursor:pointer;list-style:none;font-size:17px}
summary::-webkit-details-marker{display:none}
summary::after{content:"";flex:none;width:8px;height:8px;border:solid var(--soft);border-width:0 2px 2px 0;transform:rotate(45deg) translate(-2px,-2px)}
details[open]>summary{font-weight:600}
details[open]>summary::after{transform:rotate(225deg) translate(-2px,-2px)}
.body{padding:0 16px 16px}
.body p{margin:10px 0}
.body ul,.body ol{margin:10px 0;padding-left:1.5em}
.body li{margin:6px 0}
.body dl{margin:4px 0}
.row{padding:12px 0;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
dt{font-weight:600}
dd{margin:2px 0 0}
.label{color:var(--soft);font-size:14px;margin-right:8px}
mark{background:var(--sand);color:inherit;border-radius:3px}
[hidden]{display:none!important}
</style>
<main class="wrap"><p id="none" role="status" hidden>找不到符合的內容。換個短一點的詞，例如「下載」「邀請」。</p>
${chapters.map(({ id, title, topics }) => `<section id="${id}"><h2>${escape(title)}</h2><div class="list">${topics.map(topic =>
    `<details><summary>${escape(topic.title)}</summary><div class="body">${topic.html}</div></details>`).join('')}</div></section>`).join('\n')}
</main>
<script>{
const box = document.getElementById('q'), none = document.getElementById('none')
const topics = [...document.querySelectorAll('details')].map(el => ({ el, home: el.innerHTML, title: el.querySelector('summary').textContent.toLowerCase() }))
const highlight = (root, words) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const node of nodes) {
    let rest = node
    while (rest) {
      const text = rest.data.toLowerCase()
      const hits = words.map(word => [text.indexOf(word), word.length]).filter(([at]) => at >= 0).sort((a, b) => a[0] - b[0] || b[1] - a[1])
      if (!hits.length) break
      const hit = rest.splitText(hits[0][0])
      rest = hit.splitText(hits[0][1])
      const mark = document.createElement('mark')
      hit.replaceWith(mark)
      mark.append(hit)
    }
  }
}
const search = () => {
  const words = box.value.trim().toLowerCase().split(/\\s+/).filter(Boolean)
  let found = 0
  for (const { el, home, title } of topics) {
    el.innerHTML = home
    const all = text => words.every(word => text.includes(word))
    const match = all(el.textContent.toLowerCase())
    el.hidden = !match
    el.open = words.length > 0 && match
    if (!match) continue
    found++
    if (!words.length) continue
    // In a long list of answers, keep only the rows that match.
    const rows = [...el.querySelectorAll('.row')], kept = rows.filter(row => all(row.textContent.toLowerCase()))
    if (kept.length && !all(title)) for (const row of rows) row.hidden = !kept.includes(row)
    highlight(el, words)
  }
  for (const section of document.querySelectorAll('section')) section.hidden = !section.querySelector('details:not([hidden])')
  none.hidden = found > 0
}
box.addEventListener('input', () => { search(); if (box.value.trim()) scrollTo(0, 0) })
document.querySelector('.find nav').addEventListener('click', event => {
  if (event.target.closest('a') && box.value) { box.value = ''; search() }
})
}</script></body></html>
`

mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, page)
console.log(output)
