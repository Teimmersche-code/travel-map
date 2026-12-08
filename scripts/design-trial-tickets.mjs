import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const trial = new URL('../design-trials/tickets.html', import.meta.url)
const output = new URL('../docs/screenshots/design-trials/', import.meta.url)
const captures = [
  ['a', 'standard'], ['c', 'standard'], ['ac', 'standard'], ['d', 'standard'], ['c', 'large'],
]

await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })
  for (const [variant, size] of captures) {
    await page.goto(new URL(`#${variant}`, trial).href)
    const layout = await page.evaluate(async size => {
      const root = document.documentElement
      root.dataset.fontSize = size
      window.scrollTo(0, 0)
      await document.fonts.ready
      const cards = [...document.querySelectorAll('section:target article')]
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
    assert.equal(layout.count, 6)
    assert.ok(layout.visibleCards >= 3, `${variant}: fewer than three cards in the first screen`)
    assert.ok(layout.stampsClear, `${variant}: stamp overlaps the title`)
    assert.equal(layout.titleSize, size === 'large' ? '22px' : '20px')
    const name = `ticket-${variant}${size === 'large' ? '-large' : ''}.png`
    await page.screenshot({ path: fileURLToPath(new URL(name, output)), fullPage: true })
    console.log(`${name}: ${layout.count} cards, scrollWidth/clientWidth ${layout.scrollWidth}/${layout.width}`)
  }
} finally {
  await browser.close()
}
