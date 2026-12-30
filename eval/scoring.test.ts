import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scoreDraft } from './scoring.ts'

const expected = [{ path: 'a.pdf', kind: 'page', position: 2, quote: '14 syncs' }] as const
const draft = {
  report: '# 本周进展\n14 syncs [a.pdf:P2]\n# 风险与待决\n暂无\n# 下一步\n暂无',
  actions: [{ task: 'Review [a.pdf:P2]' }]
}
const documents = new Map([['a.pdf', ['Title', '14 syncs']]])
const read = (text: string) => ({
  ok: true,
  name: 'read_chunk',
  result: { supported: true, path: 'a.pdf', start: 2, end: 2, text, truncated: false }
})
test('scores a template against the actual PDF page, its observations and rubric', () => {
  const score = scoreDraft('weekly_report', draft, documents, [read('14 syncs')], expected)
  assert.equal(score.passed, true)
  assert.equal(score.supported, 1)
  assert.equal(score.covered, 1)
})
test('rejects incorrect excerpts, wrong template, missing actions, incomplete evidence and absent drafts', () => {
  for (const candidate of [
    null,
    { ...draft, actions: [] },
    { ...draft, report: draft.report.replace('进展', '确认') },
    { ...draft, actions: [{ task: 'Review [a.pdf:P3]' }] }
  ]) {
    assert.equal(
      scoreDraft('weekly_report', candidate, documents, [read('14 syncs')], expected).passed,
      false
    )
  }
  for (const text of ['14', '15 syncs']) {
    assert.equal(
      scoreDraft('weekly_report', draft, documents, [read(text)], expected).passed,
      false
    )
  }
  assert.equal(
    scoreDraft('weekly_report', draft, new Map(), [read('14 syncs')], expected).passed,
    false
  )
})
