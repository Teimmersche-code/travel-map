import assert from 'node:assert/strict'
import test from 'node:test'
import { hasFormChanges } from '../src/ui/form-changes.ts'

test('a changed field or an added country needs confirmation', () => {
  const opened = { name: '星港散步', countries: ['AT'], date: '' }
  assert.equal(hasFormChanges(opened, { ...opened, date: '2027-05-08' }), true)
  assert.equal(hasFormChanges(opened, { ...opened, countries: ['AT', 'DE'] }), true)
})

test('an unchanged form and a form edited back to its opening values close directly', () => {
  const opened = { name: '星港散步', links: [{ label: '示意', url: 'https://example.invalid' }] }
  const draft = structuredClone(opened)
  assert.equal(hasFormChanges(opened, draft), false)
  draft.links[0].label = '新的名稱'
  assert.equal(hasFormChanges(opened, draft), true)
  draft.links[0].label = '示意'
  assert.equal(hasFormChanges(opened, draft), false)
})

test('opening defaults alone are not a change', () => {
  const defaults = { name: '星港散步（匯入）', timezone: 'Asia/Taipei', date: '2027-05-08', color: '#186a96' }
  assert.equal(hasFormChanges(defaults, { ...defaults }), false)
})
