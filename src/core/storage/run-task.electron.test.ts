import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runTask } from '../agent/run-task.ts'
import { createMockProvider } from '../llm/mock-provider.ts'
import { openDatabase } from './db.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'
import { createEventSnapshot } from '../../../test/support/event-snapshot.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'

const testFile = import.meta.filename

function withDatabase(context: { after: (fn: () => void) => void }, workspace: string) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-run-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const db = openDatabase(join(directory, 'jarvis.sqlite'))
  context.after(() => {
    db.close()
  })
  const saved = createWorkspaceRepository(db).save(workspace)
  const tasks = createTaskRepository(db)
  const task = tasks.create(saved.id)
  return { db, tasks, taskId: task.id }
}

test('records a complete tool round trip as an ordered event stream', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'search_docs', args: { query: 'duplicate filenames' } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report: 'Result: offline import processed 48 records.',
          actions: [{ task: 'Test duplicate filenames', owner: 'Mira', due: '2026-12-01' }]
        }
      }
    ]
  })

  const result = await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.'
  })

  assert.equal(result.kind.kind, 'draft')
  assert.equal(tasks.get(taskId)?.status, 'AWAITING_APPROVAL')
  createEventSnapshot(testFile, 'tool-round-trip').compare(tasks.listEvents(taskId))
})

test('records a guard failure and moves the task to FAILED', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })

  const result = await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    limits: { maxSteps: 2 }
  })

  assert.equal(result.kind.kind, 'failed')
  assert.equal(tasks.get(taskId)?.status, 'FAILED')
  createEventSnapshot(testFile, 'max-steps').compare(tasks.listEvents(taskId))
})

test('reports each committed event sequence to the host', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'propose_draft', args: { report: 'Done', actions: [] } }]
  })
  const sequences: number[] = []

  await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    onEventAppended: (sequence) => sequences.push(sequence)
  })

  // 1-2 are task_created and RUNNING; the runtime's own events start at 3.
  assert.deepEqual(sequences, [3, 4, 5, 6])
  assert.equal(tasks.listEvents(taskId).at(-1)?.sequence, 7)
})

test('fails the task and rethrows when an event cannot be recorded', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })
  const broken = new Error('synthetic write failure')

  await assert.rejects(
    runTask({
      tasks,
      provider,
      workspace: fixture.path,
      taskId,
      systemPrompt: 'Draft a cited weekly report.',
      userMessage: 'Summarize Orchard.',
      // Throws inside the tool-call callback, which runs within the loop's try block.
      onEventAppended: (sequence) => {
        if (sequence === 4) throw broken
      }
    }),
    broken
  )

  assert.equal(tasks.get(taskId)?.status, 'FAILED')
  // No guard_triggered: a broken host is not reported as a run outcome.
  assert.deepEqual(
    tasks.listEvents(taskId).map((event) => event.type),
    ['task_created', 'task_status_changed', 'step_started', 'tool_called', 'task_status_changed']
  )
})
