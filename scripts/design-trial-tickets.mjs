import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const trial = new URL('../design-trials/tickets.html', import.meta.url)
const output = new URL('../docs/screenshots/design-trials/', import.meta.url)
const captures = [
  ['a', 'standard'], ['c', 'standard'], ['ac', 'standard'], ['d', 'standard'], ['c', 'large'],
  ['a2', 'standard'], ['a2', 'large'], ['a2-list', 'standard'],
]

async function verifyA2(page, variant) {
  const visibleCards = page.locator('#a2 article:visible')
  const titles = await visibleCards.locator('h2').allTextContents()
  if (variant === 'a2-list') {
    const readingOrder = await visibleCards.evaluateAll(cards => cards
      .sort((first, second) => first.offsetTop - second.offsetTop)
      .map(card => card.querySelector('h2').textContent))
    assert.deepEqual(readingOrder, ['星港散步', '白嶺三城漫遊', '雲港新旅程'])
    assert.ok(await page.getByRole('button', { name: '新增行程' }).isVisible())
    assert.ok(await page.getByText('已封存（1）', { exact: true }).isVisible())
  } else {
    assert.equal(titles.length, 8)
    assert.ok(await visibleCards.nth(6).getByText('等 5 國').isVisible())
    assert.deepEqual(await visibleCards.last().locator('dt').allTextContents(),
      ['出發 · 2027', '回程 · 2028', '人數', '離線地圖'])
  }

  const regions = new Intl.DisplayNames(['zh-Hant'], { type: 'region' })
  for (const row of await visibleCards.locator('.countries').all()) {
    const codes = (await row.getAttribute('data-codes')).split(' ')
    assert.deepEqual(await row.locator('.country').allTextContents(), codes.map(code => regions.of(code)))
    assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth), 'country row overflows')
  }
  for (const time of await visibleCards.locator('time').all()) {
    const date = new Date(await time.getAttribute('datetime'))
    const weekday = '日一二三四五六'[date.getUTCDay()]
    assert.equal(await time.textContent(), `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${weekday}）`)
  }
}

await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })
  const selected = process.argv.includes('--a2') ? captures.filter(([id]) => id.startsWith('a2')) : captures
  for (const [variant, size] of selected) {
    await page.goto(new URL(`#${variant}`, trial).href)
    const layout = await page.evaluate(async size => {
      const root = document.documentElement
      root.dataset.fontSize = size
      window.scrollTo(0, 0)
      await document.fonts.ready
      const section = document.querySelector(':target').closest('section')
      const cards = [...section.querySelectorAll('article')].filter(card => card.getClientRects().length)
      const fits = cards.every(card => {
        const bounds = card.getBoundingClientRect()
        return bounds.left >= 0 && bounds.right <= root.clientWidth && card.scrollWidth <= card.clientWidth
      })
      const stampsClear = cards.every(card => {
        const stamp = card.querySelector('.stamp')
        return !stamp || card.querySelector('h2').getBoundingClientRect().right <= stamp.getBoundingClientRect().left
      })
      return {
        width: root.clientWidth, scrollWidth: root.scrollWidth, fits, stampsClear, count: cards.length,
        visibleCards: cards.filter(card => card.getBoundingClientRect().bottom <= window.innerHeight).length,
        titleSize: getComputedStyle(cards[0].querySelector('h2')).fontSize,
      }
    }, size)
    assert.equal(layout.width, 390)
    assert.ok(layout.scrollWidth <= layout.width && layout.fits, `${variant}: horizontal overflow`)
    const expectedCount = { 'a2': 8, 'a2-list': 3 }[variant] ?? 6
    assert.equal(layout.count, expectedCount)
    assert.ok(layout.visibleCards >= 3, `${variant}: fewer than three cards in the first screen`)
    assert.ok(layout.stampsClear, `${variant}: stamp overlaps the title`)
    assert.equal(layout.titleSize, size === 'large' ? '22px' : '20px')
    if (variant.startsWith('a2')) await verifyA2(page, variant)
    const name = `ticket-${variant}${size === 'large' ? '-large' : ''}.png`
    await page.screenshot({ path: fileURLToPath(new URL(name, output)), fullPage: true })
    console.log(`${name}: ${layout.count} cards, scrollWidth/clientWidth ${layout.scrollWidth}/${layout.width}`)
  }
} finally {
  await browser.close()
}
