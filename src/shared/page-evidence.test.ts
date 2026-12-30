import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEvidence } from './evidence.ts'

test('interprets PDF positions as pages in both tools and rejects a line label or a blank scan', () => {
  const evidence = createEvidence()
  const page = { path: 'brief.PDF', kind: 'page', start: 1, end: 2 } as const
  evidence.record({
    ok: true,
    name: 'search_docs',
    result: {
      matches: [{ path: page.path, line: 1, text: 'First' }],
      unsupported: [],
      truncated: false
    }
  })
  evidence.record({
    ok: true,
    name: 'read_chunk',
    result: {
      supported: true,
      path: page.path,
      start: 2,
      end: 3,
      text: 'Second\n',
      truncated: false
    }
  })
  assert.equal(evidence.excerpt(page), 'First\nSecond')
  assert.equal(evidence.excerpt({ ...page, kind: 'line' }), null)
  assert.equal(evidence.excerpt({ ...page, end: 3 }), null)
})
