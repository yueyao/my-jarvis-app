import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { createConsentRepository } from '../../core/storage/consent-repo.ts'
import { openDatabase } from '../../core/storage/db.ts'
import { createTaskRepository } from '../../core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../core/storage/workspace-repo.ts'
import type { HostRequest } from '../../shared/host-protocol.ts'
import { taskChannels } from '../../shared/ipc-channels.ts'
import type { Task } from '../../shared/domain-types.ts'
import { registerTaskIpc } from './task.ipc.ts'

const rendererUrl = 'file:///synthetic/out/renderer/index.html'
type Handler = (event: IpcMainInvokeEvent, payload?: unknown) => unknown

function setup(t: TestContext) {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const workspaces = createWorkspaceRepository(db)
  const workspace = workspaces.save('/synthetic/workspace')
  const other = workspaces.save('/synthetic/other')
  const tasks = createTaskRepository(db)
  const consents = createConsentRepository(db)
  const sent: HostRequest[] = []
  const changed: string[] = []
  let key: string | null = 'sk-synthetic-test-key'
  let keyReads = 0
  const host = {
    ensureStarted: () => Promise.resolve(),
    send: (request: HostRequest) => {
      sent.push(request)
      return Promise.resolve()
    }
  }
  const handlers = new Map<string, Handler>()
  const mainFrame = { url: rendererUrl }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  registerTaskIpc(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
    () => window,
    rendererUrl,
    {
      tasks,
      consents,
      host,
      readApiKey: () => {
        keyReads += 1
        return key
      },
      workspacePath: (id) => workspaces.list().find((entry) => entry.id === id)?.path,
      notifyTaskChanged: (id) => changed.push(id)
    }
  )
  const invoke = async (channel: string, payload?: unknown, trusted = true): Promise<unknown> => {
    const handler = handlers.get(channel)
    assert.ok(handler)
    return await handler(
      { sender: trusted ? webContents : {}, senderFrame: mainFrame } as IpcMainInvokeEvent,
      payload
    )
  }
  const input = { workspaceId: workspace.id, template: 'meeting_followup', request: '整理会议' }
  return {
    tasks,
    consents,
    workspace,
    other,
    host,
    sent,
    changed,
    handlers,
    invoke,
    input,
    setKey: (value: string | null) => {
      key = value
    },
    keyReads: () => keyReads
  }
}

test('registers task handlers and persists the selected template, request and event stream', async (t) => {
  const { handlers, invoke, input, workspace, sent, consents } = setup(t)
  assert.deepEqual(
    [...handlers.keys()].sort(),
    Object.values(taskChannels)
      .filter((channel) => channel !== taskChannels.changed)
      .sort()
  )
  const task = (await invoke(taskChannels.create, input)) as Task
  assert.equal(task.template, input.template)
  assert.equal(task.request, input.request)
  assert.deepEqual(await invoke(taskChannels.list, workspace.id), [task])
  const events = await invoke(taskChannels.events, task.id)
  assert.ok(Array.isArray(events) && events.length === 1)
  consents.grant(workspace.id, 1)
  await invoke(taskChannels.start, task.id)
  assert.deepEqual(sent, [
    {
      v: 1,
      type: 'start',
      taskId: task.id,
      workspace: workspace.path,
      template: input.template,
      request: input.request,
      apiKey: 'sk-synthetic-test-key'
    }
  ])
  assert.ok(!JSON.stringify(events).includes('sk-synthetic'))
})

test('rejects all task requests from untrusted senders before reading data or keys', async (t) => {
  const { invoke, input, tasks, workspace, sent, keyReads } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '写周报')
  for (const [channel, payload] of [
    [taskChannels.list, workspace.id],
    [taskChannels.create, input],
    [taskChannels.events, task.id],
    [taskChannels.start, task.id]
  ] as const) {
    await assert.rejects(invoke(channel, payload, false), /Untrusted IPC request/)
  }
  assert.equal(keyReads(), 0)
  assert.deepEqual(sent, [])
  assert.equal(tasks.listByWorkspace(workspace.id).length, 1)
})

test('rejects malformed task IDs and requests without creating or sending tasks', async (t) => {
  const { invoke, input, tasks, workspace, sent } = setup(t)
  for (const channel of [taskChannels.list, taskChannels.events, taskChannels.start]) {
    for (const payload of [undefined, 42, '../workspace', { id: workspace.id }]) {
      await assert.rejects(invoke(channel, payload), /Invalid (workspace|task) ID/)
    }
  }
  for (const payload of [
    undefined,
    {},
    { ...input, template: 'unknown' },
    { ...input, request: '' },
    { ...input, request: '   ' },
    { ...input, request: 'x'.repeat(4001) },
    { ...input, extra: true }
  ]) {
    await assert.rejects(invoke(taskChannels.create, payload), /Invalid task request/)
  }
  await assert.rejects(
    invoke(taskChannels.create, { ...input, workspaceId: randomUUID() }),
    /unknown_workspace/
  )
  assert.deepEqual(tasks.listByWorkspace(workspace.id), [])
  assert.deepEqual(sent, [])
})

test('requires the task workspace consent and a configured key before dispatch', async (t) => {
  const { invoke, tasks, workspace, other, consents, sent, setKey } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '写周报')
  consents.grant(other.id, 1)
  await assert.rejects(invoke(taskChannels.start, task.id), /Consent/)
  consents.grant(workspace.id, 1)
  consents.revoke(workspace.id)
  await assert.rejects(invoke(taskChannels.start, task.id), /Consent/)
  consents.grant(workspace.id, 1)
  setKey(null)
  await assert.rejects(invoke(taskChannels.start, task.id), /api_key_missing/)
  assert.deepEqual(sent, [])
})

test('rejects replay of a task that has already started', async (t) => {
  const { invoke, tasks, workspace, consents, sent } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '写周报')
  tasks.transition(task.id, 'RUNNING')
  consents.grant(workspace.id, 1)
  await assert.rejects(invoke(taskChannels.start, task.id), /Task is not pending/)
  assert.deepEqual(sent, [])
  assert.equal(tasks.get(task.id)?.status, 'RUNNING')
})

test('rechecks consent after asynchronous host startup', async (t) => {
  const { invoke, tasks, workspace, consents, sent, host } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '写周报')
  consents.grant(workspace.id, 1)
  host.ensureStarted = () => {
    consents.revoke(workspace.id)
    return Promise.resolve()
  }
  await assert.rejects(invoke(taskChannels.start, task.id), /Consent/)
  assert.deepEqual(sent, [])
})

test('does not send a migrated task without its original request', async (t) => {
  const { invoke, tasks, workspace, consents, sent, keyReads } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '')
  consents.grant(workspace.id, 1)
  await assert.rejects(invoke(taskChannels.start, task.id), /Missing task request/)
  assert.equal(keyReads(), 0)
  assert.deepEqual(sent, [])
})

test('does not dispatch after the task changes or the key is removed during startup', async (t) => {
  const { invoke, tasks, workspace, consents, host, sent, setKey } = setup(t)
  const task = tasks.create(workspace.id, 'weekly_report', '写周报')
  consents.grant(workspace.id, 1)
  host.ensureStarted = () => {
    setKey(null)
    return Promise.resolve()
  }
  await assert.rejects(invoke(taskChannels.start, task.id), /api_key_missing/)
  host.ensureStarted = () => {
    tasks.transition(task.id, 'CANCELLED')
    return Promise.resolve()
  }
  await assert.rejects(invoke(taskChannels.start, task.id), /Task is not pending/)
  assert.deepEqual(sent, [])
})
