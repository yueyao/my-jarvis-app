import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'

// T6 base version: kill a host that is running the real core runtime after a chosen
// event, then reopen the same database and check what survived.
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
