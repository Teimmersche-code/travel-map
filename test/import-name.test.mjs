import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultImportName } from '../src/trips/import-name.ts'

test('the import name keeps the suffix and fits the form length limit', () => {
  assert.equal(defaultImportName(' 星港散步 '), '星港散步（匯入）')
  assert.equal(defaultImportName('星'.repeat(100)), '星'.repeat(96) + '（匯入）')
  assert.equal(defaultImportName('星' + '🌟'.repeat(50)), '星' + '🌟'.repeat(47) + '（匯入）')
})
