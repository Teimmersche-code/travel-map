import assert from 'node:assert/strict'
import test from 'node:test'
import { countryCodes, countryName, isCountryList, searchCountries } from '../src/trips/countries.ts'

test('the ISO list has 249 unique uppercase alpha-2 codes', () => {
  assert.equal(countryCodes.length, 249)
  assert.equal(new Set(countryCodes).size, 249)
  assert.ok(countryCodes.every(code => /^[A-Z]{2}$/.test(code)))
  assert.ok(isCountryList([]))
  assert.ok(isCountryList(countryCodes.slice(0, 10)))
  assert.ok(!isCountryList(countryCodes.slice(0, 11)))
  assert.ok(!isCountryList(['AT', 'AT']))
  assert.ok(!isCountryList(['ZZ']))
})

test('countries can be searched in Traditional Chinese, in English, or by code', () => {
  assert.equal(countryName('AT'), '奧地利')
  assert.equal(countryName('AT', 'en'), 'Austria')
  for (const text of ['奧地利', 'austria', ' AT ']) assert.ok(searchCountries(text).includes('AT'))
})
