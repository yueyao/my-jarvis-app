import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate, selectCases } from './evaluate.ts'

test('T10 replays both templates and a PDF against current tool implementations without a key', async () => {
  for (const scenario of selectCases('01,08,09')) {
    const result = await evaluate(scenario, { provider: 'replay' })
    assert.equal(result.passed, true, scenario.id)
    assert.equal(result.covered, 2)
    assert.equal(result.tokens, null)
    assert.ok(result.observations.length > 0)
  }
})
test('reducing retrieval length or count removes support for expected citations', async () => {
  const [scenario] = selectCases('09')
  assert.ok(scenario)
  const short = await evaluate(scenario, {
    provider: 'replay',
    budget: { characters: 24, parts: 2 }
  })
  assert.equal(short.passed, false)
  assert.equal(short.covered, 0)
  const narrow = await evaluate(scenario, {
    provider: 'replay',
    budget: { characters: 96, parts: 1 }
  })
  assert.equal(narrow.passed, false)
  assert.equal(narrow.status, 'FAILED')
  assert.throws(() => selectCases('05,../../09'), /Unsupported/)
})
