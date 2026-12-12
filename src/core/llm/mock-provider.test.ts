import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMockProvider } from './mock-provider.ts'
import { ProviderError, type StreamEvent } from './provider.ts'

async function collect(stream: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const events: StreamEvent[] = []
  for await (const event of stream) events.push(event)
  return events
}

const request = { messages: [{ role: 'user' as const, content: 'hi' }] }

test('streams scripted text in chunks and ends with one done event', async () => {
  const provider = createMockProvider({ steps: [{ kind: 'text', text: 'abcdef', chunks: 3 }] })
  const events = await collect(provider.stream(request))
  assert.deepEqual(
    events.filter((event) => event.type === 'text').map((event) => event.text),
    ['ab', 'cd', 'ef']
  )
  assert.deepEqual(events.at(-1), {
    type: 'done',
    finishReason: 'stop',
    message: { role: 'assistant', content: 'abcdef' }
  })
  assert.equal(provider.requests.length, 1)
})

test('numbers generated tool-call ids per provider', async () => {
  const script = { steps: [{ kind: 'tool_call' as const, name: 'list_files', args: {} }] }
  for (const provider of [createMockProvider(script), createMockProvider(script)]) {
    const events = await collect(provider.stream(request))
    const done = events.at(-1)
    assert.equal(done?.type === 'done' ? done.message.toolCalls?.[0]?.id : '', 'call_1')
  }
})

test('raises scripted provider errors and mid-stream cuts', async () => {
  const failing = createMockProvider({ steps: [{ kind: 'error', code: 'unauthorized' }] })
  await assert.rejects(collect(failing.stream(request)), { code: 'unauthorized' })

  const cut = createMockProvider({ steps: [{ kind: 'cut', afterChunks: 0 }] })
  await assert.rejects(collect(cut.stream(request)), { code: 'network' })
})

test('hangs until the request is aborted, then reports cancellation', async () => {
  const controller = new AbortController()
  const provider = createMockProvider({ steps: [{ kind: 'hang' }] })
  const pending = collect(provider.stream({ ...request, signal: controller.signal }))
  controller.abort()
  await assert.rejects(
    pending,
    (error) => error instanceof ProviderError && error.code === 'cancelled'
  )
})

test('fails or repeats the last step once the script is exhausted', async () => {
  const strict = createMockProvider({ steps: [] })
  await assert.rejects(collect(strict.stream(request)), { code: 'bad_response' })

  const looping = createMockProvider({
    steps: [{ kind: 'text', text: 'again' }],
    onExhausted: 'repeat-last'
  })
  // A scripted provider is consumed once; every later turn replays the last step.
  assert.equal((await collect(looping.stream(request))).at(-1)?.type, 'done')
  assert.equal((await collect(looping.stream(request))).at(-1)?.type, 'done')
  assert.equal(looping.requests.length, 2)
})
