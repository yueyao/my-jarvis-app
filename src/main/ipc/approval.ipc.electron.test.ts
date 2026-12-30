import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { createEventSnapshot } from '../../../test/support/event-snapshot.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'
import { packagedScripts } from '../../../test/support/packaged-scenarios.ts'
import { runTask } from '../../core/agent/run-task.ts'
import { createMockProvider } from '../../core/llm/mock-provider.ts'
import { openDatabase } from '../../core/storage/db.ts'
import { createTaskRepository } from '../../core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../core/storage/workspace-repo.ts'
import { registerApprovalIpc } from './approval.ipc.ts'

function handlers(db: ReturnType<typeof openDatabase>) {
  const mainFrame = { url: 'file:///synthetic/index.html' }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  const map = new Map<string, (event: IpcMainInvokeEvent, payload: unknown) => unknown>()
  const notifications: string[] = []
  registerApprovalIpc(
    { handle: (name, handler) => map.set(name, handler) },
    () => window,
    mainFrame.url,
    db,
    (id) => notifications.push(id)
  )
  const invoke = (data: unknown, trusted = true) => {
    const handler = map.get('approval:decide')
    assert.ok(handler)
    return handler(
      { sender: trusted ? webContents : {}, senderFrame: mainFrame } as IpcMainInvokeEvent,
      data
    )
  }
  return { invoke, notifications }
}

async function setup(t: TestContext) {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  t.after(() => fixture.remove())
  const root = fixture.path
  const file = join(root, '..', 'jarvis.sqlite')
  const db = openDatabase(file)
  t.after(() => {
    if (db.open) db.close()
  })
  const workspace = createWorkspaceRepository(db).save(root)
  const tasks = createTaskRepository(db)
  const task = tasks.create(workspace.id, 'weekly_report', 'Summarize the workspace.')
  const result = await runTask({
    tasks,
    workspace: root,
    taskId: task.id,
    template: task.template,
    provider: createMockProvider(packagedScripts.weekly_report),
    systemPrompt: 'Weekly report',
    userMessage: task.request
  })
  assert.equal(result.kind.kind, 'draft')
  const request = { taskId: task.id, draftSequence: 16, decision: 'approve' }
  const directory = 'Jarvis-Output/' + task.id
  return { db, tasks, root, task, file, directory, request, ...handlers(db) }
}

test('approves only the recorded draft once and returns the same receipt after restart', async (t) => {
  const { db, tasks, root, task, file, directory, request, invoke, notifications } = await setup(t)
  assert.deepEqual(readdirSync(root), ['notes.md'])
  const outcome = { status: 'COMPLETED', directory }
  assert.deepEqual(invoke(request), outcome)
  const report = join(root, directory, '报告.md')
  assert.match(readFileSync(report, 'utf8'), /48 条示例记录/)
  const inode = statSync(report).ino
  assert.deepEqual(invoke(request), outcome)
  assert.deepEqual(notifications, [task.id])
  assert.equal(tasks.get(task.id)?.status, 'COMPLETED')
  assert.throws(() => invoke({ ...request, decision: 'reject' }))
  const events = tasks.listEvents(task.id)
  createEventSnapshot(import.meta.filename, 'approved').compare(events)
  db.close()
  writeFileSync(report, 'User edit')
  const reopened = openDatabase(file)
  try {
    assert.deepEqual(handlers(reopened).invoke(request), outcome)
    assert.equal(readFileSync(report, 'utf8'), 'User edit')
    assert.equal(statSync(report).ino, inode)
    assert.deepEqual(createTaskRepository(reopened).listEvents(task.id), events)
  } finally {
    reopened.close()
  }
})

test('rejects a draft without touching the workspace and cannot approve it later', async (t) => {
  const { tasks, root, task, request, invoke, notifications } = await setup(t)
  const before = statSync(root, { bigint: true }).mtimeNs
  const reject = { ...request, decision: 'reject' }
  assert.deepEqual(invoke(reject), { status: 'REJECTED' })
  assert.equal(tasks.get(task.id)?.status, 'REJECTED')
  assert.throws(() => invoke(request))
  assert.equal(statSync(root, { bigint: true }).mtimeNs, before)
  assert.deepEqual(readdirSync(root), ['notes.md'])
  assert.deepEqual(notifications, [task.id])
  createEventSnapshot(import.meta.filename, 'rejected').compare(tasks.listEvents(task.id))
})

test('refuses untrusted senders, changed payloads, stale drafts and tasks without an approvable draft', async (t) => {
  const { tasks, root, task, request, invoke, notifications } = await setup(t)
  assert.throws(() => invoke(request, false), /Untrusted/)
  for (const input of [
    null,
    { ...request, decision: 'send' },
    { ...request, taskId: '../notes.md' },
    { ...request, report: 'forged' },
    { ...request, path: '../other' },
    { ...request, draftSequence: -1 }
  ])
    assert.throws(() => invoke(input), /Invalid/)
  for (const input of [
    { ...request, draftSequence: 4 },
    { ...request, taskId: randomUUID() }
  ])
    assert.throws(() => invoke(input))
  const pending = tasks.create(task.workspaceId, task.template, 'new')
  assert.throws(() => invoke({ ...request, taskId: pending.id }))
  tasks.transition(pending.id, 'RUNNING')
  tasks.transition(pending.id, 'AWAITING_APPROVAL')
  assert.throws(() => invoke({ ...request, taskId: pending.id }))
  assert.deepEqual(notifications, [])
  assert.deepEqual(readdirSync(root), ['notes.md'])
})

test('rolls back a decision if its status event fails and allows a subsequent explicit approval', async (t) => {
  const { db, tasks, root, request, invoke } = await setup(t)
  const before = tasks.listEvents(request.taskId)
  db.exec(
    "CREATE TRIGGER abort_status BEFORE INSERT ON task_events WHEN NEW.type='task_status_changed' BEGIN SELECT RAISE(ABORT,'failed'); END"
  )
  assert.throws(() => invoke(request))
  assert.deepEqual(tasks.listEvents(request.taskId), before)
  assert.equal(tasks.get(request.taskId)?.status, 'AWAITING_APPROVAL')
  assert.deepEqual(readdirSync(root), ['notes.md'])
  db.exec('DROP TRIGGER abort_status')
  assert.ok(invoke(request))
})

test('rechecks the path at approval time and leaves no decision when publication fails', async (t) => {
  const { tasks, root, request, invoke, notifications } = await setup(t)
  const other = createWorkspaceFixture('09-sundial-meeting')
  t.after(() => other.remove())
  const before = tasks.listEvents(request.taskId)
  symlinkSync(other.path, join(root, 'Jarvis-Output'))
  assert.throws(() => invoke(request), /^Error: Unable to decide draft$/)
  assert.deepEqual(readdirSync(other.path), ['notes.md'])
  assert.deepEqual(tasks.listEvents(request.taskId), before)
  assert.equal(tasks.get(request.taskId)?.status, 'AWAITING_APPROVAL')
  assert.deepEqual(notifications, [])
})

test('a failed SQLite commit after rename can be reconciled by a new approval without replacing either file', async (t) => {
  const { db, root, directory, tasks, request, invoke } = await setup(t)
  db.exec(
    "CREATE TABLE commit_failure (missing TEXT REFERENCES tasks(id) DEFERRABLE INITIALLY DEFERRED); CREATE TRIGGER fail_commit AFTER UPDATE ON tasks BEGIN INSERT INTO commit_failure VALUES('nonexistent'); END"
  )
  const original = tasks.listEvents(request.taskId)
  assert.throws(() => invoke(request), /Unable to decide draft/)
  assert.equal(tasks.get(request.taskId)?.status, 'AWAITING_APPROVAL')
  assert.deepEqual(tasks.listEvents(request.taskId), original)
  const artifacts = ['报告.md', '行动清单.csv'].map((name) => join(root, directory, name))
  const ids = artifacts.map((path) => statSync(path).ino)
  db.exec('DROP TRIGGER fail_commit')
  // After a restart we must not claim that the published files were rejected.
  assert.throws(
    () => handlers(db).invoke({ ...request, decision: 'reject' }),
    /Draft already published/
  )
  assert.deepEqual(tasks.listEvents(request.taskId), original)
  assert.deepEqual(invoke(request), { status: 'COMPLETED', directory })
  assert.deepEqual(
    artifacts.map((path) => statSync(path).ino),
    ids
  )
  assert.equal(tasks.get(request.taskId)?.status, 'COMPLETED')
})
