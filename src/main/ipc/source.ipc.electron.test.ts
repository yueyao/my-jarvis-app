import assert from 'node:assert/strict'
import { readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'
import type { TaskEvent } from '../../shared/domain-types.ts'
import type { SourcePreview } from '../../shared/ipc-contracts.ts'
import { openDatabase } from '../../core/storage/db.ts'
import { createTaskRepository } from '../../core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../core/storage/workspace-repo.ts'
import { registerSourceIpc } from './source.ipc.ts'

function setup(t: TestContext, pdf = false) {
  const fixture = createWorkspaceFixture(pdf ? '08-fen-weekly' : '01-orchard-weekly')
  t.after(() => fixture.remove())
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const tasks = createTaskRepository(db)
  const workspace = createWorkspaceRepository(db).save(fixture.path)
  const task = tasks.create(workspace.id, 'weekly_report', 'Demo')
  const snapshot = pdf ? 'indexed-run.electron.test.pdf' : 'run-task.electron.test.tool-round-trip'
  const events = JSON.parse(
    readFileSync(join('src/core/storage', snapshot + '.events.json'), 'utf8')
  ) as TaskEvent[]
  for (const event of events.slice(1)) tasks.appendEvent(task.id, event.type, event.payload)
  const mainFrame = { url: 'file:///synthetic/index.html' }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  const handlers = new Map<string, (event: IpcMainInvokeEvent, payload: unknown) => unknown>()
  registerSourceIpc(
    { handle: (key, handler) => handlers.set(key, handler) },
    () => window,
    mainFrame.url,
    tasks
  )
  const handler = handlers.get('source:locate')
  const request = { taskId: task.id, label: pdf ? 'brief.pdf:P2' : 'notes.md:L2' }
  async function invoke(payload: unknown = request, trusted = true): Promise<SourcePreview> {
    assert.ok(handler)
    return (await handler(
      { sender: trusted ? webContents : {}, senderFrame: mainFrame } as IpcMainInvokeEvent,
      payload
    )) as SourcePreview
  }
  return { invoke, request, root: fixture.path }
}

test('locates a recorded line with context and distinguishes a later edit or missing line', async (t) => {
  const { invoke, root } = setup(t)
  const result = await invoke()
  assert.equal(result.status, 'current')
  assert.equal(result.rows[1]?.text, 'Offline import processed all 48 sample records.')
  assert.equal(result.rows[1]?.selected, true)
  assert.equal(result.rows[0]?.selected, false)
  writeFileSync(
    join(root, 'notes.md'),
    'new\nCorrection: Offline import processed all 48 sample records.'
  )
  assert.equal((await invoke()).status, 'changed')
  writeFileSync(join(root, 'notes.md'), 'new\nrevised')
  assert.equal((await invoke()).status, 'changed')
  writeFileSync(join(root, 'notes.md'), 'new')
  assert.deepEqual(await invoke(), { status: 'missing', rows: [] })
})

test('locates the second page of a PDF', async (t) => {
  const { invoke } = setup(t, true)
  const result = await invoke()
  assert.equal(result.status, 'current')
  assert.match(result.rows.find((row) => row.selected)?.text ?? '', /14 successful syncs/)
})

test('rejects unauthorized senders, unknown citations, traversal and links out of the workspace', async (t) => {
  const { invoke, root, request } = setup(t)
  await assert.rejects(invoke(request, false), /Untrusted/)
  await assert.rejects(invoke({ ...request, path: 'notes.md' }), /Invalid/)
  await assert.rejects(invoke({ ...request, taskId: 'invalid' }), /Invalid/)
  await assert.rejects(invoke({ ...request, label: 'notes.md:L1' }), /Unknown/)
  await assert.rejects(invoke({ ...request, label: '../notes.md:L2' }), /Unknown/)
  const other = createWorkspaceFixture('09-sundial-meeting')
  t.after(() => other.remove())
  unlinkSync(join(root, 'notes.md'))
  symlinkSync(join(other.path, 'notes.md'), join(root, 'notes.md'))
  assert.deepEqual(await invoke(), { status: 'missing', rows: [] })
})
