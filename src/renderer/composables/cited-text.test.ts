import assert from 'node:assert/strict'
import { test } from 'node:test'
import { citedLines } from './cited-text.ts'

test('keeps citation spelling and surrounding text while targeting the canonical range', () => {
  const lines = citedLines(
    '# 决议\r\n核对 [纪要.txt:L02-4][纪要.txt:L2-L4]。\n未解析 [a:L0] <b>原样</b>'
  )
  assert.equal(lines[0]?.heading, true)
  assert.equal(lines[0]?.parts[0]?.text, '决议')
  const parts = lines[1]?.parts ?? []
  assert.equal(parts.map((part) => part.text).join(''), '核对 [纪要.txt:L02-4][纪要.txt:L2-L4]。')
  assert.deepEqual(
    parts.map((part) => part.target),
    [null, '纪要.txt:L2-L4', '纪要.txt:L2-L4', null]
  )
  assert.equal(new Set(parts.map((part) => part.key)).size, parts.length)
  assert.equal(lines[2]?.parts[0]?.text, '未解析 [a:L0] <b>原样</b>')
})
