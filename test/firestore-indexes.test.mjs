import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

function isCallNamed(node, name) {
  if (!node || !ts.isCallExpression(node)) return false
  const callee = node.expression
  return (ts.isPropertyAccessExpression(callee) ? callee.name : callee).text === name
}

test('src queries do not order by descending Firestore document ID', async () => {
  const root = new URL('../src/', import.meta.url)
  const violations = []
  for (const file of await readdir(root, { recursive: true })) {
    if (!/\.[jt]sx?$/.test(file)) continue
    const code = await readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8')
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest)
    function visit(node) {
      if (isCallNamed(node, 'orderBy')) {
        const [field, direction] = node.arguments
        const isDocumentId = isCallNamed(field, 'documentId') ||
          (field && ts.isStringLiteralLike(field) && field.text === '__name__')
        if (isDocumentId && direction && ts.isStringLiteralLike(direction) && direction.text === 'desc') {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
          violations.push(`${file}:${line + 1}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  assert.deepEqual(violations, [], 'Descending document ID ordering requires a Firestore index')
})
