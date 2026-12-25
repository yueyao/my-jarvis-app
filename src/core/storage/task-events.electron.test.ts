import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDatabase } from './db.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'

function withTask(
  context: { after: (fn: () => void) => void },
  body: (deps: {
    tasks: ReturnType<typeof createTaskRepository>
    taskId: string
    workspace: string
  }) => void
) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-events-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const db = openDatabase(join(directory, 'jarvis.sqlite'))
  context.after(() => db.close())
  const workspace = createWorkspaceRepository(db).save(directory)
  const tasks = createTaskRepository(db)
  const task = tasks.create(workspace.id, 'weekly_report', 'Summarize the workspace.')
  body({ tasks, taskId: task.id, workspace: workspace.path })
}

test('appends runtime events in order and keeps them append-only', (context) => {
  withTask(context, ({ tasks, taskId }) => {
    tasks.transition(taskId, 'RUNNING')
    tasks.appendEvent(taskId, 'step_started', { step: 1 })
    tasks.appendEvent(taskId, 'model_text', { step: 1, text: 'Checking the workspace.' })
    tasks.appendEvent(taskId, 'tool_called', {
      step: 1,
      callId: 'call_1',
      name: 'list_files',
      args: {}
    })

    const events = tasks.listEvents(taskId)
    assert.deepEqual(
      events.map(({ sequence, type }) => [sequence, type]),
      [
        [1, 'task_created'],
        [2, 'task_status_changed'],
        [3, 'step_started'],
        [4, 'model_text'],
        [5, 'tool_called']
      ]
    )
    assert.equal(tasks.get(taskId)?.status, 'RUNNING')
  })
})

test('rejects unknown tasks and rolls back a failed append', (context) => {
  withTask(context, ({ tasks, taskId }) => {
    assert.throws(() => tasks.appendEvent('missing-task', 'step_started', { step: 1 }), /Unknown/)
    const before = tasks.listEvents(taskId).length
    // A payload that is not valid JSON cannot satisfy the column CHECK.
    assert.throws(() => tasks.appendEvent(taskId, 'step_started', undefined))
    assert.equal(tasks.listEvents(taskId).length, before)
  })
})
