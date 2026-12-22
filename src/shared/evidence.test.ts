import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEvidence, citationsIn } from './evidence.ts'

const range = { path: '纪要.txt', kind: 'line', start: 2, end: 4 } as const
const read = {
  ok: true,
  name: 'read_chunk',
  result: {
    supported: true,
    path: range.path,
    start: 3,
    end: 4,
    text: '第三行\n第四行',
    truncated: true
  }
}
const search = {
  ok: true,
  name: 'search_docs',
  result: {
    matches: [{ path: range.path, line: 2, text: '第二行' }],
    unsupported: [],
    truncated: false
  }
}

test('joins observed lines across successful search and read results in the same task', () => {
  const evidence = createEvidence()
  evidence.record(search)
  assert.equal(evidence.excerpt(range), null)
  evidence.record(read)
  assert.equal(evidence.excerpt(range), '第二行\n第三行\n第四行')
  assert.equal(evidence.excerpt({ ...range, end: 5 }), null)
  assert.equal(evidence.excerpt({ ...range, end: Number.MAX_SAFE_INTEGER }), null)
  assert.equal(evidence.excerpt({ ...range, path: 'elsewhere.txt' }), null)
  assert.equal(evidence.excerpt({ ...range, kind: 'page' }), null)
  assert.equal(createEvidence().excerpt(range), null)
})

test('ignores failed, unsupported, malformed, blank and unrelated observations', () => {
  const evidence = createEvidence()
  for (const result of [
    null,
    { ...read, ok: false },
    { ...read, name: 'list_files' },
    { ...read, result: { ...read.result, supported: false, reason: 'unsupported' } },
    { ...read, result: { ...read.result, text: 'missing line' } },
    { ...read, result: { ...read.result, text: '  \n' } },
    { ...search, result: { matches: [] } }
  ])
    evidence.record(result)
  assert.equal(evidence.excerpt({ ...range, start: 3 }), null)
  assert.equal(evidence.excerpt({ ...range, start: 3, end: 3 }), null)
})

test('rejects gaps even if both ends are present and does not join paths across lines', () => {
  const evidence = createEvidence()
  evidence.record({
    ...search,
    result: {
      ...search.result,
      matches: [
        ...search.result.matches,
        { path: range.path, line: 4, text: '第四行' },
        { path: range.path, line: 6, text: '第六行' }
      ]
    }
  })
  assert.equal(evidence.excerpt(range), null)
  assert.deepEqual(citationsIn('[a\nb.md:L1] [notes.md:L2] [notes.md:L2]'), [
    { path: 'notes.md', kind: 'line', start: 2, end: 2 }
  ])
})
