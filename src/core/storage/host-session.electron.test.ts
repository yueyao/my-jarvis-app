import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createHostSession } from '../agent/host-session.ts'
import { createMockProvider, type MockScript } from '../llm/mock-provider.ts'
import type { HostMessage } from '../../shared/host-protocol.ts'
import { openDatabase } from './db.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'

function setup(context: { after: (fn: () => void) => void }, script: MockScript) {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-host-'))
  const db = openDatabase(join(directory, 'jarvis.sqlite'))
  context.after(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
    fixture.remove()
  })
  const workspace = createWorkspaceRepository(db).save(fixture.path)
  const tasks = createTaskRepository(db)
  const messages: HostMessage[] = []
  const keys: string[] = []
  const session = createHostSession({
    tasks,
    emit: (message) => messages.push(message),
    provider: (apiKey) => {
      keys.push(apiKey)
      return createMockProvider(script)
    }
  })
  const start = (taskId: string) =>
    session.handle({
      v: 1,
      type: 'start',
      taskId,
      workspace: fixture.path,
      template: 'weekly_report',
      request: 'Summarize Orchard.',
      apiKey: 'sk-synthetic-test-key'
    })
  return { session, tasks, messages, keys, workspaceId: workspace.id, start }
}

test('runs a task and reports each event, then the outcome', async (context) => {
  const { tasks, messages, keys, workspaceId, start } = setup(context, {
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report:
            '# 本周进展\n完成检查。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\n继续跟进。[notes.md:L2]',
          actions: []
        }
      }
    ]
  })
  const task = tasks.create(workspaceId, 'weekly_report', 'Summarize the workspace.')

  await start(task.id)

  assert.deepEqual(keys, ['sk-synthetic-test-key'])
  assert.deepEqual(
    messages.map((message) => message.type),
    [...Array<string>(11).fill('event'), 'finished']
  )
  assert.deepEqual(messages.at(-1), {
    v: 1,
    type: 'finished',
    taskId: task.id,
    outcome: 'awaiting_approval'
  })
  assert.equal(tasks.get(task.id)?.status, 'AWAITING_APPROVAL')
  // The key stays in host memory; it never reaches the event stream.
  assert.ok(!JSON.stringify(tasks.listEvents(task.id)).includes('sk-synthetic'))
})

test('rejects a second task while one is running and cancels on request', async (context) => {
  const { session, tasks, messages, workspaceId, start } = setup(context, {
    steps: [{ kind: 'hang' }]
  })
  const first = tasks.create(workspaceId, 'weekly_report', 'Summarize the workspace.')
  const second = tasks.create(workspaceId, 'weekly_report', 'Summarize the workspace.')

  const running = start(first.id)
  assert.equal(session.isBusy(), true)
  await start(second.id)
  assert.deepEqual(messages.at(-1), { v: 1, type: 'error', code: 'busy', taskId: second.id })

  await session.handle({ v: 1, type: 'cancel', taskId: 'other-task' })
  assert.deepEqual(messages.at(-1), {
    v: 1,
    type: 'error',
    code: 'unknown_task',
    taskId: 'other-task'
  })

  await session.handle({ v: 1, type: 'cancel', taskId: first.id })
  await running
  assert.equal(session.isBusy(), false)
  assert.deepEqual(messages.at(-1), {
    v: 1,
    type: 'finished',
    taskId: first.id,
    outcome: 'cancelled'
  })
  assert.equal(tasks.get(first.id)?.status, 'CANCELLED')
  assert.equal(tasks.get(second.id)?.status, 'PENDING')
})

test('shutdown aborts the active run and bad messages get a typed error', async (context) => {
  const { session, tasks, messages, workspaceId, start } = setup(context, {
    steps: [{ kind: 'hang' }]
  })
  const task = tasks.create(workspaceId, 'weekly_report', 'Summarize the workspace.')
  const running = start(task.id)
  await session.handle({ v: 1, type: 'shutdown' })
  await running
  assert.equal(tasks.get(task.id)?.status, 'CANCELLED')

  session.rejectBadMessage()
  assert.deepEqual(messages.at(-1), { v: 1, type: 'error', code: 'bad_message' })
})

test('reports run_failed when the task cannot be started', async (context) => {
  const { messages, start } = setup(context, { steps: [] })
  await start('missing-task')
  assert.deepEqual(messages.at(-1), {
    v: 1,
    type: 'error',
    code: 'run_failed',
    taskId: 'missing-task'
  })
})
