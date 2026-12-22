import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createHostSession } from '../../src/core/agent/host-session.ts'
import { createMockProvider } from '../../src/core/llm/mock-provider.ts'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'
import type { HostMessage } from '../../src/shared/host-protocol.ts'
import { createWorkspaceFixture } from './workspace-fixture.ts'

// T6 base version: kill a host that is running the real core runtime after a chosen
// event, then reopen the same database with a normal host and check what survived.
const crashHost = new URL('./crash-host.ts', import.meta.url).pathname

function runCrashHost(filename: string, crashAt: number) {
  const electron = process.env.ELECTRON_EXEC_PATH
  if (!electron) throw new Error('ELECTRON_EXEC_PATH is not set')
  // better-sqlite3 is built for Electron's ABI, so the child runs Electron as Node too.
  return spawnSync(electron, ['--experimental-strip-types', crashHost, filename, String(crashAt)], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
}

test('a host killed mid-run leaves committed events intact and the task RUNNING', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-crash-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')

  // Event 5 is the first tool_result: the host dies between a tool call and the next turn.
  const result = runCrashHost(filename, 5)
  assert.equal(result.status, 17, `crash-host did not crash: ${result.stderr}`)

  const db = openDatabase(filename)
  context.after(() => db.close())
  const [task] = db.prepare<[], { id: string }>('SELECT id FROM tasks').all()
  assert.ok(task)
  const tasks = createTaskRepository(db)
  assert.equal(tasks.get(task.id)?.status, 'RUNNING')
  assert.deepEqual(
    tasks.listEvents(task.id).map(({ sequence, type }) => [sequence, type]),
    [
      [1, 'task_created'],
      [2, 'task_status_changed'],
      [3, 'step_started'],
      [4, 'tool_called'],
      [5, 'tool_result']
    ]
  )
})

test('a normal host can run a new task on the database a crashed host left behind', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-crash-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')
  assert.equal(runCrashHost(filename, 4).status, 17)

  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const db = openDatabase(filename)
  context.after(() => db.close())
  const tasks = createTaskRepository(db)
  const workspaceId = db
    .prepare<[string, string, string], { id: string }>(
      'INSERT INTO workspaces (id, path, created_at) VALUES (?, ?, ?) RETURNING id'
    )
    .get('fixture-workspace', fixture.path, new Date().toISOString())?.id
  assert.ok(workspaceId)
  const task = tasks.create(workspaceId, 'weekly_report', 'Summarize Orchard.')
  const messages: HostMessage[] = []
  const session = createHostSession({
    tasks,
    emit: (message) => messages.push(message),
    provider: () =>
      createMockProvider({
        steps: [
          { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
          { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
          {
            kind: 'tool_call',
            name: 'propose_draft',
            args: {
              report:
                '# 本周进展\n恢复任务已运行。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\n继续审查。[notes.md:L2]',
              actions: []
            }
          }
        ]
      })
  })

  await session.handle({
    v: 1,
    type: 'start',
    taskId: task.id,
    workspace: fixture.path,
    template: 'weekly_report',
    request: 'Summarize Orchard.',
    apiKey: 'sk-synthetic'
  })

  assert.deepEqual(messages.at(-1), {
    v: 1,
    type: 'finished',
    taskId: task.id,
    outcome: 'awaiting_approval'
  })
})
