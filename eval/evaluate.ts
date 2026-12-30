import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { createWorkspaceFixture } from '../test/support/workspace-fixture.ts'
import { defaultToolGuide } from '../src/core/agent/host-session.ts'
import { systemPromptFor } from '../src/core/agent/templates.ts'
import { runTask } from '../src/core/agent/run-task.ts'
import { openDatabase } from '../src/core/storage/db.ts'
import { createWorkspaceRepository } from '../src/core/storage/workspace-repo.ts'
import { createTaskRepository } from '../src/core/storage/task-repo.ts'
import { createDeepSeekProvider } from '../src/core/llm/deepseek.ts'
import { createMockProvider } from '../src/core/llm/mock-provider.ts'
import type { Provider } from '../src/core/llm/provider.ts'
import { agentEventPayloads } from '../src/shared/agent-events.ts'
import { templateIds } from '../src/shared/agent-templates.ts'
import { listFiles } from '../src/core/tools/list-files.ts'
import type { RetrievalBudget } from '../src/core/tools/contracts.ts'
import { extractDocument } from '../src/core/indexer/extractors/index.ts'
import { readWorkspaceFile } from '../src/core/indexer/read-file.ts'
import { scoreDraft } from './scoring.ts'

const recordings = new Map([
  ['01-orchard-weekly', 'run-task.electron.test.tool-round-trip'],
  ['08-fen-weekly', 'indexed-run.electron.test.pdf'],
  ['09-sundial-meeting', 'run-task.electron.test.meeting-evidence']
])
const scenarioSchema = z.object({
  id: z.string(),
  template: z.enum(templateIds),
  request: z.string(),
  checks: z.array(
    z.object({
      evidence: z.array(
        z.object({
          path: z.string(),
          kind: z.enum(['line', 'page']),
          position: z.number().int().positive(),
          quote: z.string().min(1)
        })
      )
    })
  )
})
type Scenario = z.infer<typeof scenarioSchema>

export function selectCases(ids: string) {
  const all = scenarioSchema
    .array()
    .parse(JSON.parse(readFileSync(new URL('./fixtures/cases.json', import.meta.url), 'utf8')))
  return [...new Set(ids.split(','))].map((id) => {
    const scenario = all.find((item) => item.id.split('-')[0] === id)
    if (!scenario || !recordings.has(scenario.id))
      throw new Error('Unsupported case. Choose 01, 08 or 09.')
    return scenario
  })
}

function replay(id: string) {
  const path = new URL(
    '../src/core/storage/' + recordings.get(id) + '.events.json',
    import.meta.url
  )
  const events = z
    .array(z.object({ type: z.string(), payload: z.unknown() }))
    .parse(JSON.parse(readFileSync(path, 'utf8')))
  const steps = events
    .filter((event) => event.type === 'tool_called')
    .map((event) => {
      const { name, args } = agentEventPayloads.tool_called.parse(event.payload)
      return { kind: 'tool_call' as const, name, args }
    })
  return createMockProvider({ steps })
}

async function readSources(workspace: string) {
  const documents = new Map<string, string[]>()
  for (const file of listFiles(workspace, { limit: 500 }).files) {
    const source = await extractDocument(file.kind, await readWorkspaceFile(workspace, file.path))
    if ('parts' in source) documents.set(file.path, source.parts)
  }
  return documents
}

type Options =
  | { provider: 'replay'; budget?: RetrievalBudget }
  | { provider: 'deepseek'; apiKey: string; budget?: RetrievalBudget }
export async function evaluate(scenario: Scenario, options: Options) {
  const base =
    options.provider === 'replay'
      ? replay(scenario.id)
      : createDeepSeekProvider({ apiKey: options.apiKey })
  let tokens: number | null = null
  const provider: Provider = {
    name: base.name,
    async *stream(request) {
      for await (const event of base.stream(request)) {
        if (event.type === 'done' && event.usage)
          tokens = (tokens ?? 0) + event.usage.promptTokens + event.usage.completionTokens
        yield event
      }
    }
  }
  const fixture = createWorkspaceFixture(scenario.id)
  const db = openDatabase(':memory:')
  try {
    const workspace = createWorkspaceRepository(db).save(fixture.path)
    const tasks = createTaskRepository(db)
    const task = tasks.create(workspace.id, scenario.template, scenario.request)
    const { kind } = await runTask({
      provider,
      tasks,
      workspace: workspace.path,
      taskId: task.id,
      template: task.template,
      systemPrompt: systemPromptFor(task.template, defaultToolGuide),
      userMessage: task.request,
      ...(options.budget ? { budget: options.budget } : {})
    })
    const observations = tasks
      .listEvents(task.id)
      .filter((e) => e.type === 'tool_result')
      .map((e) => agentEventPayloads.tool_result.parse(e.payload))
      .filter((e) => e.ok && (e.name === 'search_docs' || e.name === 'read_chunk'))
    const score = scoreDraft(
      task.template,
      kind.kind === 'draft' ? kind.draft : null,
      await readSources(workspace.path),
      observations,
      scenario.checks.flatMap((check) => check.evidence)
    )
    return {
      id: scenario.id,
      status: tasks.get(task.id)?.status,
      ...score,
      tokens,
      observations: observations.map((e) => JSON.stringify(e.result))
    }
  } finally {
    db.close()
    fixture.remove()
  }
}
