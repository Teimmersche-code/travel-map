import assert from 'node:assert/strict'
import { checkLayout } from './pr7b-fix2-checks.mjs'

export async function verifyFix3C({ page, context, origin, tripId, emptyId, screenshot }) {
  const geo = ['Maison de la Lune', 'Atelier du Port', 'Marché des Lanternes', 'Place des Voiles', 'Jardin du Soir'].map((name, i) => ({
    lat: String(47.8 + i * .002), lon: String(13.04 + i * .001), name: 'Provider name',
    namedetails: { name, ...(i === 0 && { 'name:zh-TW': '月影工坊' }), ...(i === 3 && { 'name:zh': '紙帆廣場與港灣散步道' }) },
    category: 'tourism', type: 'museum', address: { town: 'Port Fictif', country_code: 'fr' },
    display_name: name + ', rue des Lanternes, Port Fictif', osm_type: 'way', osm_id: i + 10,
    extratags: { wikidata: 'Q' + (i + 101) },
  }))
  geo[3].namedetails.name += ' — Promenade des Quatre Lanternes'
  const calls = { photon: [], search: [], reverse: 0, labels: 0, translate: 0 }
  await context.route('https://photon.komoot.io/api/**', route => {
    const params = new URL(route.request().url()).searchParams
    calls.photon.push(params)
    assert.equal(params.get('lang'), 'default')
    return route.fulfill({ json: { features: geo.map(row => ({
      geometry: { coordinates: [+row.lon, +row.lat] }, properties: { name: row.namedetails.name,
        ...row.namedetails, osm_key: 'tourism', osm_value: 'museum', city: 'Port Fictif', countrycode: 'FR' },
    })) } })
  })
  await context.route('**/nominatim/search?**', route => {
    const params = new URL(route.request().url()).searchParams
    const q = params.get('q')
    calls.search.push(params)
    assert.equal(params.get('extratags'), '1')
    assert.equal(params.has('accept-language'), false)
    const empty = q.startsWith('Missing') || q.includes('Rue Inconnue') || q.startsWith('不明')
    const town = { ...geo[0], name: 'Port Fictif', namedetails: { name: 'Port Fictif' },
      category: 'place', type: 'town', display_name: 'Port Fictif, France' }
    return route.fulfill({ json: empty ? [] : q === '01000 Port Fictif, France' ? [town] : geo })
  })
  await context.route('**/nominatim/reverse?**', route => {
    calls.reverse++
    return route.fulfill({ json: { display_name: 'Rue Ajustée, Port Fictif' } })
  })
  await context.route('**/resolve?url=**', route => route.fulfill({ status: 502, json: { error: 'shortlink' } }))
  await context.route('https://www.wikidata.org/w/api.php?**', route => {
    calls.labels++
    assert.match(route.request().headers()['api-user-agent'], /GuideMap/)
    return route.fulfill({ json: { entities: {} } })
  })
  await context.route('https://api.mymemory.translated.net/get?**', route => {
    calls.translate++
    const params = new URL(route.request().url()).searchParams
    assert.deepEqual(Object.fromEntries(params), { q: geo[2].namedetails.name, langpair: 'fr|zh-TW' })
    return route.fulfill({ json: { responseStatus: 200, responseData: { translatedText: '燈籠市集' } } })
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const input = page.getByRole('searchbox')
  const results = page.locator('.location-confirm .result-select')
  const first = results.first()
  const check = async name => {
    if (name.startsWith('url-')) {
      const spacing = await page.locator('.search-failure ol').evaluate(list => ({
        gap: list.getBoundingClientRect().top - list.previousElementSibling.getBoundingClientRect().bottom,
        line: list.firstElementChild.getBoundingClientRect().height,
      }))
      assert.ok(spacing.gap <= spacing.line, name + ' instructions spacing')
    }
    await checkLayout(page, name)
    await screenshot(name)
  }
  const open = async id => {
    await page.goto(origin + '/trips/' + id)
    await page.locator('.map[aria-busy=false]').waitFor()
    if (await button('編輯行程內容').count()) await button('編輯行程內容').click()
    await button('新增地點').click()
    await input.waitFor()
  }
  const submit = async value => {
    await input.fill(value)
    await input.press('Enter')
  }
  await open(tripId)
  await check('input')
  await input.fill('Lanterne')
  await button('沒看到？看完整搜尋結果').waitFor()
  assert.deepEqual(calls.photon.at(-1).getAll('countrycode'), ['at', 'de', 'fr'])
  await check('suggestions')
  await page.locator('.result-select').first().click()
  await first.waitFor()
  assert.equal(await button('看全部').count(), 0)
  await check('single')
  await button('返回搜尋').click()
  await button('沒看到？看完整搜尋結果').click()
  await results.nth(4).waitFor()
  assert.equal(await first.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.search-pin').count(), 5)
  assert.equal(calls.search.at(-1).get('countrycodes'), 'at,de,fr')
  await page.getByText('在 奧地利、德國 等 3 國 搜尋', { exact: true }).waitFor()
  await check('results')
  await button('圖釘 3 · Marché des Lanternes').click()
  assert.equal(await results.nth(2).getAttribute('aria-pressed'), 'true')
  await check('third')
  await results.nth(3).click()
  await check('long-name')
  await button('看全部').click()
  await button('搜尋所有國家').click()
  await page.getByText('所有國家', { exact: true }).waitFor()
  assert.equal(calls.search.at(-1).has('countrycodes'), false)
  await check('worldwide')
  await results.nth(2).click()
  await button('微調位置').click()
  await page.locator('.adjustment-origin').waitFor()
  await check('adjust-add')
  await button('完成').click()
  await page.getByText('Rue Ajustée, Port Fictif', { exact: true }).waitFor()
  assert.equal(calls.reverse, 1)
  await results.first().click()
  assert.equal(await page.locator('.result-address').innerText(), geo[0].display_name)
  await results.nth(2).click()
  assert.equal(calls.labels + calls.translate, 0)
  await button('確認位置').click()
  await page.getByText('中文為機器翻譯', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('名稱', { exact: true }).inputValue(), '燈籠市集 Marché des Lanternes')
  assert.deepEqual([calls.labels, calls.translate], [1, 1])
  await check('machine-name')
  await button('取消').click()
  await button('新增地點').click()
  await submit('Missing One')
  await page.getByRole('heading', { name: '在 奧地利、德國 等 3 國 找不到『Missing One』' }).waitFor()
  await check('missing-scoped')
  await button('搜尋所有國家').click()
  await page.getByRole('heading', { name: '找不到『Missing One』' }).waitFor()
  await button('返回搜尋').click()
  const beforeUrl = calls.search.length
  await submit('https://maps.google.com/?q=' + encodeURIComponent('不明展館 Rue Inconnue 8, Port Fictif, France'))
  await page.getByRole('heading', { name: '這個網址定位不到' }).waitFor()
  assert.deepEqual(calls.search.slice(beforeUrl).map(params => params.get('countrycodes')), [null, null])
  await check('url-no-match')
  await button('用地址建立').click()
  assert.equal(await input.inputValue(), 'Rue Inconnue 8, Port Fictif, France')
  await submit('Rue des Lanternes 12')
  await first.waitFor()
  assert.equal(calls.search.at(-1).get('countrycodes'), 'at,de,fr')
  await button('確認位置').click()
  assert.equal(await page.getByLabel('名稱', { exact: true }).inputValue(), '不明展館')
  await button('取消').click()
  await button('新增地點').click()
  await submit('https://maps.app.goo.gl/ExampleFixture')
  await page.getByRole('heading', { name: '無法讀取這個短網址' }).waitFor()
  await check('url-short')
  await button('返回搜尋').click()
  await submit('https://www.google.com/maps/dir/')
  await page.getByRole('heading', { name: '這個網址沒有地點資訊' }).waitFor()
  await check('url-empty')
  await button('返回搜尋').click()
  await submit('https://maps.google.com/?q=' + encodeURIComponent('Maison Rue Inconnue, 01000 Port Fictif, France'))
  await page.getByText(/只定位到Port Fictif/).waitFor()
  await check('town')
  await button('返回搜尋').click()
  await button('取消').click()
  await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
  await page.getByLabel('地點選單').click()
  await page.getByRole('button', { name: /^重新定位/ }).click()
  await page.locator('.adjustment-origin').waitFor()
  await check('adjust-relocate')
  await button('完成').click()
  await page.getByText('已更新位置', { exact: true }).waitFor()
  assert.equal(calls.reverse, 1)
  await open(emptyId)
  await submit('Missing Two')
  await page.getByRole('heading', { name: '找不到『Missing Two』' }).waitFor()
  assert.equal(await button('搜尋所有國家').count(), 0)
  await check('missing')
  console.log(page.viewportSize().width + 'px fix3 C passed')
}
