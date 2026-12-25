import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentEventPayloads, guardReasons, parseAgentEvent } from './agent-events.ts'
import { citationSchema, lineCitationSchema, pageCitationSchema } from './citations.ts'

test('accepts line and page citations with an ordered range', () => {
  assert.equal(citationSchema.parse({ path: 'notes.md', kind: 'line', start: 2, end: 3 }).end, 3)
  assert.equal(
    citationSchema.parse({ path: 'brief.pdf', kind: 'page', start: 1, end: 1 }).kind,
    'page'
  )
  assert.throws(
    () => lineCitationSchema.parse({ path: 'notes.md', kind: 'line', start: 3, end: 2 }),
    /before start|precede/
  )
  assert.throws(() =>
    pageCitationSchema.parse({ path: 'brief.pdf', kind: 'page', start: 0, end: 1 })
  )
  assert.throws(() => citationSchema.parse({ path: '', kind: 'line', start: 1, end: 1 }))
})

test('validates every Agent event payload at the boundary', () => {
  assert.deepEqual(parseAgentEvent('step_started', { step: 1 }), { step: 1 })
  assert.deepEqual(parseAgentEvent('model_text', { step: 1, text: 'hi' }), {
    step: 1,
    text: 'hi'
  })
  assert.throws(() => parseAgentEvent('step_started', { step: 0 }))
  assert.throws(() => parseAgentEvent('unknown_type', {}), /Unknown agent event type/)
})

test('guards enumerate the ways a run can stop', () => {
  const payload = agentEventPayloads.guard_triggered
  for (const guard of guardReasons) {
    assert.deepEqual(payload.parse({ guard, step: 1, detail: 'x' }), {
      guard,
      step: 1,
      detail: 'x'
    })
  }
  assert.equal(payload.safeParse({ guard: 'nope', step: 1, detail: 'x' }).success, false)
})

test('accepts only bounded, nonempty plans and rejects extra fields', () => {
  const plan = { steps: ['  查找记录  ', '生成周报'] }
  assert.deepEqual(parseAgentEvent('plan_created', plan), { steps: ['查找记录', '生成周报'] })
  for (const steps of [
    [],
    ['  '],
    ['同一步', ' 同一步 '],
    ['x'.repeat(201)],
    Array(13).fill('x'),
    [123]
  ]) {
    assert.throws(() => parseAgentEvent('plan_created', { steps }))
  }
  assert.throws(() => parseAgentEvent('plan_created', { ...plan, extra: true }))
})
