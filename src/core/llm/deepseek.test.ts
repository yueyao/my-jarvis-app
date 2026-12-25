import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import test, { type TestContext } from 'node:test'
import { startFakeDeepSeek, type FakeScenario } from '../../../test/support/fake-deepseek.ts'
import { createDeepSeekProvider } from './deepseek.ts'
import { ProviderError, type ChatRequest, type StreamEvent } from './provider.ts'

// L3 provider contract (docs/testing.md): every outcome against the local fake DeepSeek.
const apiKey = 'sk-synthetic-test-key'
const question: ChatRequest = { messages: [{ role: 'user', content: '本周做了什么？' }] }

async function collect(stream: AsyncIterable<StreamEvent>) {
  const events: StreamEvent[] = []
  try {
    for await (const event of stream) events.push(event)
    return { events, error: undefined }
  } catch (error) {
    assert.ok(error instanceof ProviderError, `expected ProviderError, got ${String(error)}`)
    assert.doesNotMatch(error.message, new RegExp(apiKey))
    return { events, error }
  }
}

async function withFake(t: TestContext, scenario: FakeScenario, idleTimeoutMs = 5_000) {
  const fake = await startFakeDeepSeek(scenario)
  t.after(() => fake.close())
  return {
    fake,
    provider: createDeepSeekProvider({ apiKey, baseUrl: fake.baseUrl, idleTimeoutMs })
  }
}

test('streams a reply and sends a DeepSeek chat request', async (t) => {
  const { fake, provider } = await withFake(t, { kind: 'replay', fixture: 'text' })

  const { events, error } = await collect(provider.stream(question))
  assert.equal(error, undefined)
  assert.deepEqual(events, [
    { type: 'reasoning', text: '先看' },
    { type: 'reasoning', text: '资料。' },
    { type: 'text', text: '本周' },
    { type: 'text', text: '完成了两项。' },
    {
      type: 'done',
      finishReason: 'stop',
      message: { role: 'assistant', content: '本周完成了两项。', reasoning: '先看资料。' },
      usage: { promptTokens: 20, completionTokens: 9, cacheHitTokens: 16 }
    }
  ])
  const [request] = fake.requests
  assert.equal(request?.method, 'POST')
  assert.equal(request?.url, '/chat/completions')
  assert.equal(request?.headers.authorization, `Bearer ${apiKey}`)
  assert.deepEqual(request?.body, {
    model: 'deepseek-flash',
    messages: [{ role: 'user', content: '本周做了什么？' }],
    stream: true,
    stream_options: { include_usage: true }
  })
})

test('returns tool calls and sends tools, reasoning and tool results back', async (t) => {
  const { fake, provider } = await withFake(t, { kind: 'replay', fixture: 'tool-call' })
  const listFiles = {
    name: 'list_files',
    description: '列出工作区文件',
    parameters: { type: 'object', properties: { dir: { type: 'string' } } }
  }
  const request: ChatRequest = {
    tools: [listFiles],
    messages: [
      { role: 'system', content: '你是助手' },
      { role: 'user', content: '看看笔记' },
      {
        role: 'assistant',
        content: '',
        reasoning: '先列文件',
        toolCalls: [{ id: 'call_9', name: 'list_files', arguments: '{}' }]
      },
      { role: 'tool', toolCallId: 'call_9', content: '["a.md"]' }
    ]
  }

  const { events } = await collect(provider.stream(request))
  assert.deepEqual(events.at(-1), {
    type: 'done',
    finishReason: 'tool_calls',
    message: {
      role: 'assistant',
      content: '',
      reasoning: '需要列出文件。',
      toolCalls: [{ id: 'call_0', name: 'list_files', arguments: '{"dir":"notes"}' }]
    },
    usage: { promptTokens: 20, completionTokens: 9, cacheHitTokens: 16 }
  })
  const body = fake.requests[0]?.body as { messages: unknown; tools: unknown }
  assert.deepEqual(body.tools, [{ type: 'function', function: listFiles }])
  assert.deepEqual(body.messages, [
    { role: 'system', content: '你是助手' },
    { role: 'user', content: '看看笔记' },
    {
      role: 'assistant',
      content: '',
      reasoning_content: '先列文件',
      tool_calls: [
        { id: 'call_9', type: 'function', function: { name: 'list_files', arguments: '{}' } }
      ]
    },
    { role: 'tool', tool_call_id: 'call_9', content: '["a.md"]' }
  ])
})

// Recorded real responses: assert stable outcomes, not every chunk, so re-recording keeps passing.
test('assembles a recorded real tool call that has no reasoning', async (t) => {
  const { provider } = await withFake(t, { kind: 'replay', fixture: 'recorded-tool-call' })

  const { events, error } = await collect(provider.stream(question))
  assert.equal(error, undefined)
  assert.equal(events.length, 1, 'empty reasoning deltas produce no events')
  const done = events.at(-1)
  assert.equal(done?.type, 'done')
  if (done?.type !== 'done') return
  assert.equal(done.finishReason, 'tool_calls')
  assert.equal(done.message.content, '')
  assert.equal('reasoning' in done.message, false, 'no reasoning to send back')
  const [call] = done.message.toolCalls ?? []
  assert.equal(call?.name, 'get_current_time')
  assert.match(call?.id ?? '', /^call_/)
  assert.deepEqual(JSON.parse(call?.arguments ?? ''), { timezone: 'Asia/Shanghai' })
  assert.ok(done.usage && done.usage.cacheHitTokens <= done.usage.promptTokens)
})

test('assembles a recorded real answer from fine-grained chunks', async (t) => {
  const { provider } = await withFake(t, { kind: 'replay', fixture: 'recorded-answer' })

  const { events, error } = await collect(provider.stream(question))
  assert.equal(error, undefined)
  const done = events.at(-1)
  assert.equal(done?.type, 'done')
  if (done?.type !== 'done') return
  const joined = (type: 'reasoning' | 'text') =>
    events.flatMap((event) => (event.type === type ? [event.text] : [])).join('')
  assert.ok(events.every((event) => event.type === 'done' || event.text !== ''))
  assert.equal(done.finishReason, 'stop')
  assert.equal(done.message.content, joined('text'))
  assert.equal(done.message.reasoning, joined('reasoning'))
  assert.match(done.message.content, /上海/)
  assert.equal(done.message.toolCalls, undefined)
  assert.ok(done.usage && done.usage.cacheHitTokens <= done.usage.promptTokens)
})

test('classifies HTTP error statuses', async (t) => {
  const cases = [
    [400, 'invalid_request'],
    [401, 'unauthorized'],
    [402, 'insufficient_balance'],
    [408, 'timeout'],
    [422, 'invalid_request'],
    [429, 'rate_limited'],
    [500, 'server_error'],
    [503, 'server_error']
  ] as const
  for (const [status, code] of cases) {
    const { provider } = await withFake(t, { kind: 'status', status })
    const { events, error } = await collect(provider.stream(question))
    assert.deepEqual(events, [])
    assert.equal(error?.code, code, `status ${status}`)
    assert.equal(error?.status, status)
  }
})

test('reports a refused connection as a network error', async () => {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  server.close()
  await once(server, 'close')

  const provider = createDeepSeekProvider({ apiKey, baseUrl: `http://127.0.0.1:${address.port}` })
  const { error } = await collect(provider.stream(question))
  assert.equal(error?.code, 'network')
})

test('reports a connection dropped mid-stream as a network error', async (t) => {
  const { provider } = await withFake(t, { kind: 'cut', afterChunks: 4 })

  const { events, error } = await collect(provider.stream(question))
  assert.equal(error?.code, 'network')
  assert.deepEqual(events.at(-1), { type: 'text', text: '本周' })
})

test('reports a stream that ends before [DONE] as a network error', async (t) => {
  const { provider } = await withFake(t, { kind: 'replay', fixture: 'truncated' })

  const { events, error } = await collect(provider.stream(question))
  assert.equal(error?.code, 'network')
  assert.equal(events.length, 2)
})

test('times out before any response bytes arrive', async (t) => {
  const { provider } = await withFake(t, { kind: 'stall', afterChunks: 0 }, 100)
  const { events, error } = await collect(provider.stream(question))
  assert.equal(error?.code, 'timeout')
  assert.deepEqual(events, [])
})

test('times out after two streamed deltas', { timeout: 10000 }, async (t) => {
  const { provider } = await withFake(t, { kind: 'stall', afterChunks: 3 }, 5000)
  // Start counting silence only after the client has consumed both deltas.
  // The middle SSE chunk is a comment. CI scheduling cannot use up virtual time.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const stream = provider.stream(question)[Symbol.asyncIterator]()
  assert.deepEqual((await stream.next()).value, { type: 'reasoning', text: '先看' })
  assert.deepEqual((await stream.next()).value, { type: 'reasoning', text: '资料。' })
  const next = stream.next()
  t.mock.timers.tick(5000)
  await assert.rejects(next, { code: 'timeout' })
})

test('cancels mid-stream when the caller aborts', async (t) => {
  const { provider } = await withFake(t, { kind: 'stall', afterChunks: 4 })
  const controller = new AbortController()
  const events: StreamEvent[] = []

  const stream = provider.stream({ ...question, signal: controller.signal })
  const outcome = (async () => {
    for await (const event of stream) {
      events.push(event)
      if (event.type === 'text') controller.abort()
    }
  })()
  await assert.rejects(
    outcome,
    (error) => error instanceof ProviderError && error.code === 'cancelled'
  )
  assert.deepEqual(events.at(-1), { type: 'text', text: '本周' })
})

test('does not send a request when already cancelled', async (t) => {
  const { fake, provider } = await withFake(t, { kind: 'replay', fixture: 'text' })

  const { error } = await collect(provider.stream({ ...question, signal: AbortSignal.abort() }))
  assert.equal(error?.code, 'cancelled')
  assert.equal(fake.requests.length, 0)
})

test('rejects a success response that is not a DeepSeek stream', async (t) => {
  const { provider } = await withFake(t, { kind: 'replay', fixture: 'not-a-stream' })

  const { error } = await collect(provider.stream(question))
  assert.equal(error?.code, 'bad_response')
})
