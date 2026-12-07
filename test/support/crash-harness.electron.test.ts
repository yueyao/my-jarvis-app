import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../src/core/storage/workspace-repo.ts'

// T6 (docs/testing.md) base version: run in a child process (crash-host) that kills
// itself right after appending N events, then reopen the same database and assert
// the task is still recoverable. The crash point is passed in, never compiled in.
const crashHost = new URL('./crash-host.ts', import.meta.url).pathname

test('a host that dies mid-run leaves the task recoverable from task_events', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-crash-'))
  try {
    const filename = join(directory, 'jarvis.sqlite')
    const { spawnSync } = await import('node:child_process')
    // better-sqlite3 is built for Electron's ABI, so the child must also run Electron
    // as Node (T6 / ADR-0003).
    // The runner exports ELECTRON_EXEC_PATH; resolving 'electron' inside Electron gives
    // the module object, not the binary path.
    const electronBinary = process.env.ELECTRON_EXEC_PATH
    if (!electronBinary) throw new Error('ELECTRON_EXEC_PATH is not set')
    const result = spawnSync(
      electronBinary,
      ['--experimental-strip-types', crashHost, filename, '4'],
      { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }
    )
    // The crash host exits by process.exit(17) after the injection fires.
    if (result.status !== 17) {
      throw new Error(`crash-host exited ${String(result.status)}: ${result.stderr}`)
    }

    const db = openDatabase(filename)
    try {
      const tasks = createTaskRepository(db)
      const [task] = db
        .prepare<[], { id: string; status: string }>('SELECT id, status FROM tasks')
        .all()
      if (!task) throw new Error('crash host did not create a task')
      const events = tasks.listEvents(task.id)
      assert.equal(events.length, 4)
      assert.equal(task.status, 'RUNNING')
      // A recovery step can inspect the last committed event and resume from there.
      assert.equal(events.at(-1)?.sequence, 4)
      assert.ok(createWorkspaceRepository(db).list().length > 0)
    } finally {
      db.close()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
