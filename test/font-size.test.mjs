import assert from 'node:assert/strict'
import test from 'node:test'
import { getFontSize, getRouteTextSize, initFontSize, readFontSize, setFontSize, subscribeFontSize } from '../src/ui/font-size.ts'

function mockDocument(t) {
  const dataset = {}
  const style = new Map()
  mockGlobal(t, 'document', { documentElement: { dataset, style: { setProperty: style.set.bind(style) } } })
  return { dataset, style }
}

function mockGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
}

test('font size defaults to standard, including when the stored value is invalid', t => {
  const { dataset, style } = mockDocument(t)
  const values = new Map()
  mockGlobal(t, 'localStorage', { getItem: name => values.get(name) })
  assert.equal(readFontSize(), 'standard')
  values.set('travel-map:font-size', 'invalid')
  initFontSize()
  assert.equal(dataset.fontSize, 'standard')
  assert.equal(style.get('--marker-text-size'), '14px')
  assert.equal(getRouteTextSize(), 12)
})

test('font size uses the existing key and updates the root and route label subscribers', t => {
  const { dataset, style } = mockDocument(t)
  const values = new Map([['travel-map:font-size', 'small']])
  mockGlobal(t, 'localStorage', { getItem: name => values.get(name), setItem: values.set.bind(values) })
  initFontSize()
  assert.equal(getFontSize(), 'small')
  assert.equal(getRouteTextSize(), 10)
  const sizes = []
  const stop = subscribeFontSize(() => sizes.push(getRouteTextSize()))
  t.after(stop)
  setFontSize('large')
  assert.equal(readFontSize(), 'large')
  assert.equal(dataset.fontSize, 'large')
  assert.equal(style.get('--marker-text-size'), '17px')
  assert.deepEqual(sizes, [15])
})

test('unavailable localStorage preserves the session selection', t => {
  const { dataset } = mockDocument(t)
  const deny = () => { throw new Error('storage blocked') }
  mockGlobal(t, 'localStorage', { getItem: deny, setItem: deny })
  initFontSize()
  assert.equal(getFontSize(), 'standard')
  setFontSize('large')
  assert.equal(getFontSize(), 'large')
  assert.equal(dataset.fontSize, 'large')
})
