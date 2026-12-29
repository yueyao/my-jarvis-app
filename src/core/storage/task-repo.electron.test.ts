import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { openDatabase } from './db.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'

test('extends a bootstrap database and restores the task and its ordered events after reopening', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-db-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')
  const bootstrap = new Database(filename)
  bootstrap.exec(`
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
    INSERT INTO workspaces VALUES ('existing-workspace', '/synthetic/workspace', '2026-11-28T00:00:00.000Z');
  `)
  bootstrap.close()

  const db = openDatabase(filename)
  const tasks = createTaskRepository(db)
  let taskId: string
  try {
    assert.equal(createWorkspaceRepository(db).list()[0]?.id, 'existing-workspace')
    const task = tasks.create('existing-workspace', 'weekly_report', 'Summarize the workspace.')
    taskId = task.id
    assert.equal(task.status, 'PENDING')
    assert.notEqual(
      tasks.create('existing-workspace', 'weekly_report', 'Summarize the workspace.').id,
      taskId
    )
    assert.throws(
      () => tasks.create('missing-workspace', 'weekly_report', 'Summarize the workspace.'),
      { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' }
    )
    assert.throws(() => tasks.transition(taskId, 'COMPLETED'), /PENDING to COMPLETED/)
    assert.equal(tasks.listEvents(taskId).length, 1)
    tasks.transition(taskId, 'RUNNING')
    tasks.transition(taskId, 'AWAITING_APPROVAL')
    tasks.transition(taskId, 'COMPLETED')
    assert.throws(() => tasks.transition(taskId, 'RUNNING'), /COMPLETED to RUNNING/)
  } finally {
    db.close()
  }

  const reopened = openDatabase(filename)
  try {
    const restored = createTaskRepository(reopened)
    assert.equal(restored.get(taskId)?.status, 'COMPLETED')
    assert.deepEqual(
      restored.listEvents(taskId).map(({ sequence, type, payload }) => [sequence, type, payload]),
      [
        [
          1,
          'task_created',
          {
            status: 'PENDING',
            template: 'weekly_report',
            request: 'Summarize the workspace.'
          }
        ],
        [2, 'task_status_changed', { previousStatus: 'PENDING', status: 'RUNNING' }],
        [3, 'task_status_changed', { previousStatus: 'RUNNING', status: 'AWAITING_APPROVAL' }],
        [4, 'task_status_changed', { previousStatus: 'AWAITING_APPROVAL', status: 'COMPLETED' }]
      ]
    )
  } finally {
    reopened.close()
  }
})

test('protects audit rows and rolls back a status change when its event fails to append', () => {
  const db = openDatabase(':memory:')
  try {
    const workspace = createWorkspaceRepository(db).save('/synthetic/workspace')
    const tasks = createTaskRepository(db)
    const task = tasks.create(workspace.id, 'weekly_report', 'Summarize the workspace.')
    assert.throws(() => db.exec("UPDATE task_events SET type = 'changed'"), /append-only/)
    assert.throws(() => db.exec('DELETE FROM task_events'), /append-only/)
    assert.throws(
      () =>
        db.exec(`
      INSERT OR REPLACE INTO task_events SELECT * FROM task_events;
    `),
      /next event sequence/
    )
    db.exec(`
      CREATE TRIGGER simulate_append_error BEFORE INSERT ON task_events
      BEGIN SELECT RAISE(ABORT, 'event append failed'); END;
    `)
    assert.throws(() => tasks.transition(task.id, 'RUNNING'), /event append failed/)
    assert.equal(tasks.get(task.id)?.status, 'PENDING')
    assert.equal(tasks.listEvents(task.id).length, 1)
  } finally {
    db.close()
  }
})

test('indexes document line ranges and PDF pages within a workspace', () => {
  const db = openDatabase(':memory:')
  try {
    const workspace = createWorkspaceRepository(db).save('/synthetic/workspace')
    const insert = db.prepare(`
      INSERT INTO file_index (workspace_id, relative_path, location_kind, start_position, end_position)
      VALUES (?, ?, ?, ?, ?)
    `)
    insert.run(workspace.id, 'notes.md', 'line', 2, 4)
    insert.run(workspace.id, 'brief.pdf', 'page', 2, 2)
    assert.throws(() => insert.run(workspace.id, 'brief.pdf', 'page', 2, 3), {
      code: 'SQLITE_CONSTRAINT_CHECK'
    })
    assert.throws(() => insert.run(workspace.id, 'notes.md', 'line', 2, 4), {
      code: 'SQLITE_CONSTRAINT_PRIMARYKEY'
    })
    assert.throws(() => insert.run('missing', 'notes.md', 'line', 1, 1), {
      code: 'SQLITE_CONSTRAINT_FOREIGNKEY'
    })
  } finally {
    db.close()
  }
})
