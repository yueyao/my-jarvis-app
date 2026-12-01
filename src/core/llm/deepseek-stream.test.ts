import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeepSeekAssembler } from './deepseek-stream.ts'
import { ProviderError, type StreamEvent } from './provider.ts'

type ToolCallDelta = {
  index: number
  id?: string
  function?: { name?: string; arguments?: string }
}

function chunk(delta: object, finishReason: string | null = null, usage: object | null = null) {
  return JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finishReason }], usage })
}

function toolDelta(...toolCalls: ToolCallDelta[]) {
  return chunk({ tool_calls: toolCalls })
}

function feed(payloads: string[]): StreamEvent[] {
  const assembler = createDeepSeekAssembler()
  const events = payloads.flatMap((payload) => assembler.push(payload))
  assert.equal(assembler.complete, payloads.at(-1) === '[DONE]')
  return events
}

function assertProviderError(run: () => unknown, code: string) {
  assert.throws(run, (error) => error instanceof ProviderError && error.code === code)
}

const usage = {
  prompt_tokens: 30,
  completion_tokens: 5,
  total_tokens: 35,
  prompt_cache_hit_tokens: 24,
  prompt_cache_miss_tokens: 6
}

test('streams reasoning and text, then completes the assistant message with usage', () => {
  const events = feed([
    chunk({ role: 'assistant', content: null, reasoning_content: '想' }),
    chunk({ reasoning_content: '一下' }),
    chunk({ content: '你好' }),
    chunk({ content: '' }, 'stop', usage),
    '[DONE]'
  ])
  assert.deepEqual(events, [
    { type: 'reasoning', text: '想' },
    { type: 'reasoning', text: '一下' },
    { type: 'text', text: '你好' },
    {
      type: 'done',
      finishReason: 'stop',
      message: { role: 'assistant', content: '你好', reasoning: '想一下' },
      usage: { promptTokens: 30, completionTokens: 5, cacheHitTokens: 24 }
    }
  ])
})

test('merges parallel tool call deltas by index', () => {
  const [done] = feed([
    toolDelta({ index: 0, id: 'call_a', function: { name: 'list_files', arguments: '' } }),
    toolDelta({ index: 1, id: 'call_b', function: { name: 'read_chunk', arguments: '{"pa' } }),
    toolDelta({ index: 0, function: { arguments: '{"dir":' } }, { index: 1, function: {} }),
    toolDelta({ index: 0, function: { arguments: '"notes"}' } }),
    toolDelta({ index: 1, function: { arguments: 'th":"a.md"}' } }),
    chunk({}, 'tool_calls'),
    '[DONE]'
  ])
  assert.deepEqual(done, {
    type: 'done',
    finishReason: 'tool_calls',
    message: {
      role: 'assistant',
      content: '',
      toolCalls: [
        { id: 'call_a', name: 'list_files', arguments: '{"dir":"notes"}' },
        { id: 'call_b', name: 'read_chunk', arguments: '{"path":"a.md"}' }
      ]
    }
  })
})

test('maps unknown finish reasons to other and omits missing usage', () => {
  const [done] = feed([chunk({ content: '' }, 'something_new'), '[DONE]'])
  assert.deepEqual(done, {
    type: 'done',
    finishReason: 'other',
    message: { role: 'assistant', content: '' }
  })
})

test('treats a resource-exhausted finish as a server error', () => {
  const assembler = createDeepSeekAssembler()
  assertProviderError(
    () => assembler.push(chunk({}, 'insufficient_system_resource')),
    'server_error'
  )
})

test('rejects payloads that are not DeepSeek chunks', () => {
  for (const payload of ['{not json', '{"choices":"x"}', chunk({ content: 3 })]) {
    assertProviderError(() => createDeepSeekAssembler().push(payload), 'bad_response')
  }
})

test('rejects incomplete streams and tool calls', () => {
  assertProviderError(() => feed([chunk({ content: 'a' }), '[DONE]']), 'bad_response')
  assertProviderError(
    () =>
      feed([
        toolDelta({ index: 1, id: 'call_b', function: { name: 'x' } }),
        chunk({}, 'tool_calls'),
        '[DONE]'
      ]),
    'bad_response'
  )
  assertProviderError(
    () =>
      feed([toolDelta({ index: 0, function: { name: 'x' } }), chunk({}, 'tool_calls'), '[DONE]']),
    'bad_response'
  )
  assertProviderError(
    () => feed([chunk({}, 'stop'), '[DONE]', chunk({ content: 'late' })]),
    'bad_response'
  )
})
