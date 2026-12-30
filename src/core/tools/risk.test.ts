import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withPlan } from '../agent/plan.ts'
import { createToolRegistry } from './registry.ts'
import { agentRestriction } from './risk.ts'
import { createMockProvider } from '../llm/mock-provider.ts'
import { runAgent } from '../agent/runtime.ts'

test('all model-facing tools declare their effect and the agent can never authorize a write or external send', async () => {
  const tools = withPlan(
    createToolRegistry({ workspace: '/synthetic', captureDraft: () => {} }),
    () => {}
  )
  assert.deepEqual(
    tools.definitions.map((tool) => [tool.name, tool.risk]),
    [
      ['submit_plan', 'read'],
      ['list_files', 'read'],
      ['search_docs', 'read'],
      ['read_chunk', 'read'],
      ['propose_draft', 'read']
    ]
  )
  assert.equal(agentRestriction('read'), null)
  for (const risk of ['write', 'external'] as const) {
    assert.equal(agentRestriction(risk)?.code, 'approval_required')
  }
  assert.equal(agentRestriction(undefined)?.code, 'approval_required')
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['预览'] } },
      { kind: 'tool_call', name: 'write_files', args: { approved: true } },
      { kind: 'tool_call', name: 'send_email', args: { approved: true } }
    ]
  })
  const results: unknown[] = []
  await runAgent({
    provider,
    systemPrompt: 'test',
    userMessage: 'test',
    tools: tools.definitions,
    executeTool: (name, input) => tools.execute(name, input),
    currentDraft: () => null,
    limits: { maxSteps: 3 },
    onToolResult: (_step, _call, result) => results.push(result.ok ? 'ok' : result.code)
  })
  assert.deepEqual(results, ['ok', 'unknown_tool', 'unknown_tool'])
})

test('the registry checks the risk before dispatch, even when model arguments claim approval', async (t) => {
  const tools = createToolRegistry({
    workspace: '/synthetic',
    captureDraft: () => assert.fail('protected handler executed')
  })
  const tool = tools.definitions.find((definition) => definition.name === 'propose_draft')
  assert.ok(tool)
  const original = tool.risk
  t.after(() => {
    tool.risk = original
  })
  for (const risk of ['write', 'external'] as const) {
    tool.risk = risk
    const provider = createMockProvider({
      steps: [
        {
          kind: 'tool_call',
          name: tool.name,
          args: { report: 'Example', actions: [], approved: true }
        }
      ]
    })
    const results: string[] = []
    await runAgent({
      provider,
      systemPrompt: 'test',
      userMessage: 'test',
      tools: tools.definitions,
      executeTool: (name, args) => tools.execute(name, args),
      currentDraft: () => null,
      limits: { maxSteps: 1 },
      onToolResult: (_step, _call, result) => results.push(result.ok ? 'ok' : result.code)
    })
    assert.deepEqual(results, ['approval_required'])
  }
})
