import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runAgent, defaultLimits, type ToolExecution } from './runtime.ts'
import { createMockProvider, type MockProvider } from '../llm/mock-provider.ts'
import { toolDefinitions } from '../tools/registry.ts'

const baseOptions = {
  systemPrompt: 'You draft cited reports.',
  userMessage: 'Summarize the workspace.',
  tools: toolDefinitions
}

interface RunOptions {
  executeTool?: (name: string) => ToolExecution | Promise<ToolExecution>
  currentDraft?: () => { report: string; actions: { task: string }[] } | null
  limits?: {
    maxSteps?: number
    stepTimeoutMs?: number
    tokenBudget?: number
    estimatedTokensPerStep?: number
  }
  signal?: AbortSignal
  onStepStart?: () => void
}

function run(provider: MockProvider, overrides: RunOptions = {}) {
  return runAgent({
    ...baseOptions,
    provider,
    executeTool: overrides.executeTool ?? (() => ({ ok: true, result: {} })),
    currentDraft: overrides.currentDraft ?? (() => null),
    ...(overrides.limits ? { limits: overrides.limits } : {}),
    ...(overrides.signal ? { signal: overrides.signal } : {}),
    ...(overrides.onStepStart ? { onStepStart: overrides.onStepStart } : {})
  })
}

test('runs a multi-turn tool loop and returns the proposed draft', async () => {
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'list_files', args: {} },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 1, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: { report: 'Weekly summary', actions: [{ task: 'Review the export' }] }
      }
    ]
  })
  const seen: string[] = []
  const result = await run(provider, {
    executeTool: (name) => {
      seen.push(name)
      return { ok: true, result: { accepted: name === 'propose_draft' } }
    },
    currentDraft: () =>
      seen.includes('propose_draft')
        ? { report: 'Weekly summary', actions: [{ task: 'Review the export' }] }
        : null
  })

  assert.deepEqual(seen, ['list_files', 'read_chunk', 'propose_draft'])
  assert.equal(result.kind, 'draft')
  assert.equal(provider.requests.length, 3)
  // Only the first two tool results were available when the final turn began.
  const lastMessages = provider.requests[2]?.messages ?? []
  assert.equal(lastMessages.filter((message) => message.role === 'tool').length, 2)
})

test('stops at max_steps when the model never proposes a draft', async () => {
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })
  const result = await run(provider, { limits: { maxSteps: 3 } })
  assert.deepEqual(result, {
    kind: 'failed',
    code: 'max_steps',
    detail: 'Reached the 3-step limit without a draft'
  })
})

test('stops with step_timeout when a tool never settles', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'search_docs', args: { query: 'x' } }]
  })
  const result = await run(provider, {
    executeTool: () => {
      t.mock.timers.tick(20)
      return new Promise<ToolExecution>(() => undefined)
    },
    limits: { stepTimeoutMs: 20 }
  })
  assert.deepEqual(result, {
    kind: 'failed',
    code: 'step_timeout',
    detail: 'Tool call timed out'
  })
})

test('stops with token_budget when estimated usage exceeds the budget', async () => {
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })
  const result = await run(provider, {
    limits: { tokenBudget: 2_500, estimatedTokensPerStep: 1_000 }
  })
  assert.equal(result.kind, 'failed')
  assert.equal(result.kind === 'failed' ? result.code : '', 'token_budget')
})

test('feeds invalid tool arguments back to the model instead of failing the run', async () => {
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: -2, end: 0 } },
      { kind: 'tool_call', name: 'propose_draft', args: { report: 'Done', actions: [] } }
    ]
  })
  let calls = 0
  const result = await run(provider, {
    executeTool: (name) => {
      calls += 1
      return name === 'read_chunk'
        ? { ok: false, code: 'invalid_argument', message: 'start must be positive' }
        : { ok: true, result: { accepted: true } }
    },
    currentDraft: () => (calls > 1 ? { report: 'Done', actions: [] } : null)
  })

  assert.equal(result.kind, 'draft')
  const toolMessage = provider.requests[1]?.messages.find((message) => message.role === 'tool')
  assert.deepEqual(JSON.parse(toolMessage?.role === 'tool' ? toolMessage.content : '{}'), {
    error: 'invalid_argument',
    message: 'start must be positive'
  })
})

test('reports provider errors as a failed run without throwing', async () => {
  const provider = createMockProvider({ steps: [{ kind: 'error', code: 'rate_limited' }] })
  const result = await run(provider)
  assert.deepEqual(result, { kind: 'failed', code: 'provider_error', detail: 'rate_limited' })
})

test('returns cancelled when the signal aborts before a step', async () => {
  const controller = new AbortController()
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })
  let steps = 0
  const result = await run(provider, {
    signal: controller.signal,
    onStepStart: () => {
      steps += 1
      if (steps === 1) controller.abort()
    }
  })
  assert.equal(result.kind, 'cancelled')
})

test('exposes guard defaults that bound every run', () => {
  assert.ok(defaultLimits.maxSteps > 0)
  assert.ok(defaultLimits.stepTimeoutMs > 0)
  assert.ok(defaultLimits.tokenBudget > 0)
  assert.ok(defaultLimits.estimatedTokensPerStep < defaultLimits.tokenBudget)
})

test('preserves the provider assistant message for tool follow-ups without changing earlier requests', async () => {
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'list_files', args: {}, reasoning: 'synthetic-provider-field' },
      { kind: 'error', code: 'network' }
    ]
  })
  await run(provider)
  assert.equal(provider.requests[0]?.messages.length, 2)
  const prior = provider.requests[1]?.messages.find((message) => message.role === 'assistant')
  assert.equal(prior?.reasoning, 'synthetic-provider-field')
})
