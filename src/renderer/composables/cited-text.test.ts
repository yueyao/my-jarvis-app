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

test('renders the report Markdown subset while keeping HTML inert, citations active and CSV cells literal', () => {
  const text = '- **检查** `A` <img src="remote"> [notes.md:L2]'
  const [row] = citedLines(text, true)
  assert.ok(row)
  assert.equal(row.bullet, true)
  assert.deepEqual(
    row.parts.map((part) => [part.style, part.text, part.target]),
    [
      ['strong', '检查', null],
      ['plain', ' ', null],
      ['code', 'A', null],
      ['plain', ' <img src="remote"> ', null],
      ['plain', '[notes.md:L2]', 'notes.md:L2']
    ]
  )
  const [cell] = citedLines(text, false)
  assert.equal(cell?.bullet, false)
  assert.equal(cell?.parts.map((part) => part.text).join(''), text)
  assert.equal(citedLines('**未闭合', true)[0]?.parts[0]?.text, '**未闭合')
})
