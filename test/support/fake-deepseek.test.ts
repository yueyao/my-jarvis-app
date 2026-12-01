import assert from 'node:assert/strict'
import test from 'node:test'
import { readFixtureChunks, startFakeDeepSeek } from './fake-deepseek.ts'

test('fixtures split into complete SSE events of DeepSeek chunks', () => {
  for (const name of ['text', 'tool-call', 'truncated', 'recorded-tool-call', 'recorded-answer']) {
    const chunks = readFixtureChunks(name)
    assert.ok(chunks.length > 1, name)
    for (const chunk of chunks) {
      assert.match(chunk, /\n\n$/, name)
      const data = /^data: (.*)$/m.exec(chunk)?.[1]
      if (data && data !== '[DONE]') assert.doesNotThrow(() => JSON.parse(data), name)
    }
  }
  assert.throws(() => readFixtureChunks('../secret'), /Invalid fixture name/)
})

test('replays a fixture and records the request', async (t) => {
  const fake = await startFakeDeepSeek({ kind: 'replay', fixture: 'text' })
  t.after(() => fake.close())

  const response = await fetch(`${fake.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-flash' })
  })
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  assert.equal(await response.text(), readFixtureChunks('text').join(''))
  assert.equal(fake.requests.length, 1)
  assert.deepEqual(fake.requests[0]?.body, { model: 'deepseek-flash' })
  assert.equal(fake.requests[0]?.url, '/chat/completions')
})

test('answers with an error status', async (t) => {
  const fake = await startFakeDeepSeek({ kind: 'status', status: 429 })
  t.after(() => fake.close())

  const response = await fetch(fake.baseUrl, { method: 'POST' })
  assert.equal(response.status, 429)
  assert.equal(fake.requests[0]?.body, undefined)
  await response.body?.cancel()
})

test('drops the connection after the requested number of events', async (t) => {
  const fake = await startFakeDeepSeek({ kind: 'cut', afterChunks: 2 })
  t.after(() => fake.close())

  const response = await fetch(fake.baseUrl, { method: 'POST' })
  await assert.rejects(response.text(), TypeError)
})

test('closes a stalled stream when the server shuts down', async () => {
  const fake = await startFakeDeepSeek({ kind: 'stall', afterChunks: 1 })
  const response = await fetch(fake.baseUrl, { method: 'POST' })
  const reader = response.body?.getReader()
  assert.ok(reader)
  const first = await reader.read()
  assert.equal(first.done, false)
  const pending = reader.read()
  await fake.close()
  await assert.rejects(pending, TypeError)
})
