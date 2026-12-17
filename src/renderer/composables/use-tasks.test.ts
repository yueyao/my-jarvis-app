import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Task, TaskEvent } from '../../shared/domain-types'
import type { CreateTaskInput } from '../../shared/ipc-contracts'
import { useTasks } from './use-tasks.ts'

const workspaceId = 'ws-1'

function task(id: string, status: Task['status'] = 'PENDING'): Task {
  return {
    id,
    workspaceId,
    status,
    template: 'weekly_report',
    request: 'Summarize the workspace.',
    createdAt: '2026-12-07T00:00:00.000Z'
  }
}

function events(taskId: string, ...types: string[]): TaskEvent[] {
  return types.map((type, index) => ({
    taskId,
    sequence: index + 1,
    type,
    payload: type === 'step_started' ? { step: 1 } : { status: 'PENDING' },
    createdAt: '2026-12-07T00:00:00.000Z'
  }))
}

function fakeApi(stored: Task[], streams: Record<string, TaskEvent[]>) {
  const calls: string[] = []
  return {
    calls,
    stored,
    streams,
    listTasks: () => Promise.resolve([...stored]),
    createTask: (input: CreateTaskInput) => {
      calls.push(`create:${input.template}:${input.request}`)
      const created = task('task-new')
      stored.unshift(created)
      streams['task-new'] = events('task-new', 'task_created')
      return Promise.resolve(created)
    },
    listTaskEvents: (taskId: string) => Promise.resolve(streams[taskId] ?? []),
    startTask: (taskId: string) => {
      calls.push(`start:${taskId}`)
      return Promise.resolve()
    }
  }
}

test('loads tasks, selects the newest and projects its timeline', async () => {
  const api = fakeApi([task('task-2'), task('task-1')], {
    'task-2': events('task-2', 'task_created', 'step_started'),
    'task-1': events('task-1', 'task_created')
  })
  const state = useTasks(api)
  await state.load(workspaceId)
  assert.equal(state.selected.value?.id, 'task-2')
  assert.deepEqual(
    state.timeline.value?.entries.map((entry) => entry.kind),
    ['status', 'step']
  )

  await state.select('task-1')
  assert.equal(state.timeline.value?.entries.length, 1)
})

test('shows an empty state when the workspace has no tasks', async () => {
  const state = useTasks(fakeApi([], {}))
  await state.load(workspaceId)
  assert.equal(state.selected.value, null)
  assert.equal(state.timeline.value, null)
})

test('submits a task: creates it, shows it, then starts it', async () => {
  const api = fakeApi([], {})
  const state = useTasks(api)
  await state.load(workspaceId)
  await state.submit(workspaceId, 'meeting_followup', '整理会议跟进')
  assert.deepEqual(api.calls, ['create:meeting_followup:整理会议跟进', 'start:task-new'])
  assert.equal(state.selected.value?.id, 'task-new')
  assert.equal(state.timeline.value?.entries[0]?.kind, 'status')
  assert.equal(state.error.value, '')
})

test('reports a start failure without exposing the reason', async () => {
  const api = fakeApi([], {})
  api.startTask = () => Promise.reject(new Error('Consent to send workspace data is missing'))
  const state = useTasks(api)
  await state.submit(workspaceId, 'weekly_report', '写周报')
  assert.equal(state.error.value, '无法启动任务。请确认已授权发送并配置了 API Key。')
  assert.equal(state.pending.value, false)
})

test('refreshes only for tasks on screen and re-reads the selected stream', async () => {
  const api = fakeApi([task('task-1', 'RUNNING')], {
    'task-1': events('task-1', 'task_created')
  })
  const state = useTasks(api)
  await state.load(workspaceId)

  await state.refresh('task-from-another-workspace', workspaceId)
  assert.equal(state.timeline.value?.entries.length, 1)

  api.streams['task-1'] = events('task-1', 'task_created', 'step_started')
  api.stored[0] = task('task-1', 'AWAITING_APPROVAL')
  await state.refresh('task-1', workspaceId)
  assert.equal(state.timeline.value?.entries.length, 2)
  assert.equal(state.selected.value?.status, 'AWAITING_APPROVAL')
})

test('keeps the last timeline and shows an error when a refresh fails', async () => {
  const api = fakeApi([task('task-1')], { 'task-1': events('task-1', 'task_created') })
  const state = useTasks(api)
  await state.load(workspaceId)
  api.listTasks = () => Promise.reject(new Error('synthetic'))
  await state.refresh('task-1', workspaceId)
  assert.equal(state.error.value, '刷新时间线失败。')
  assert.equal(state.timeline.value?.entries.length, 1)
})

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined
  let reject: (error: Error) => void = () => undefined
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  return { promise, resolve, reject }
}

test('ignores an old task event response after selecting another task', async () => {
  const api = fakeApi([task('a'), task('b')], {})
  const state = useTasks(api)
  await state.load(workspaceId)
  const old = deferred<TaskEvent[]>()
  api.listTaskEvents = (id) =>
    id === 'a' ? old.promise : Promise.resolve(events(id, 'step_started'))
  const first = state.select('a')
  await state.select('b')
  old.resolve(events('a', 'task_created'))
  await first
  assert.equal(state.selected.value?.id, 'b')
  assert.deepEqual(
    state.timeline.value?.entries.map((entry) => entry.kind),
    ['step']
  )
})

test('ignores old workspace loads and clears its timeline during a workspace switch', async () => {
  const api = fakeApi([task('a')], { a: events('a', 'task_created') })
  const state = useTasks(api)
  await state.load(workspaceId)
  const old = deferred<Task[]>()
  api.listTasks = () => old.promise
  const first = state.load(workspaceId)
  api.listTasks = () => Promise.resolve([])
  const second = state.load('ws-2')
  assert.equal(state.timeline.value, null)
  await second
  old.resolve([task('a')])
  await first
  assert.deepEqual(state.tasks.value, [])
  assert.equal(state.pending.value, false)
})

test('ignores an older refresh that arrives after a newer refresh', async () => {
  const api = fakeApi([task('a', 'RUNNING')], { a: events('a', 'task_created') })
  const state = useTasks(api)
  await state.load(workspaceId)
  const old = deferred<Task[]>()
  api.listTasks = () => old.promise
  const first = state.refresh('a', workspaceId)
  api.listTasks = () => Promise.resolve([task('a', 'AWAITING_APPROVAL')])
  api.streams.a = events('a', 'task_created', 'draft_proposed')
  await state.refresh('a', workspaceId)
  old.resolve([task('a', 'RUNNING')])
  await first
  assert.equal(state.selected.value?.status, 'AWAITING_APPROVAL')
  assert.equal(state.timeline.value?.entries.length, 2)
})

test('keeps a created task in its workspace when the user switches during submission', async () => {
  const api = fakeApi([], {})
  const created = deferred<Task>()
  api.createTask = () => created.promise
  const state = useTasks(api)
  await state.load(workspaceId)
  const submission = state.submit(workspaceId, 'weekly_report', '写周报')
  await state.load('ws-2')
  created.resolve(task('a'))
  await submission
  assert.deepEqual(state.tasks.value, [])
  assert.equal(state.selected.value, null)
  assert.deepEqual(api.calls, ['start:a'])
})

test('restarts an existing pending task without creating a duplicate', async () => {
  const api = fakeApi([task('a'), task('b', 'RUNNING')], {})
  const state = useTasks(api)
  await state.load(workspaceId)
  const started = deferred<void>()
  api.startTask = (id) => {
    api.calls.push(`start:${id}`)
    return started.promise
  }
  const first = state.start('a')
  assert.equal(state.starting.value, true)
  await state.start('a')
  await state.start('b')
  await state.start('missing')
  started.resolve()
  await first
  assert.deepEqual(api.calls, ['start:a'])
  assert.equal(state.starting.value, false)
})

test('shows load and selection errors and ignores selecting an unknown task', async () => {
  const api = fakeApi([task('a')], {})
  const state = useTasks(api)
  api.listTasks = () => Promise.reject(new Error('synthetic'))
  await state.load(workspaceId)
  assert.equal(state.error.value, '读取任务失败。')
  api.listTasks = () => Promise.resolve([task('a')])
  await state.load(workspaceId)
  api.listTaskEvents = () => Promise.reject(new Error('synthetic'))
  await state.select('a')
  assert.equal(state.error.value, '读取时间线失败。')
  await state.select('missing')
  assert.equal(state.selected.value?.id, 'a')
})

test('retains the creation event and description when the host is busy', async () => {
  const api = fakeApi([], {})
  api.startTask = () => Promise.reject(new Error('Agent host unavailable: busy'))
  const state = useTasks(api)
  await state.submit(workspaceId, 'weekly_report', '写周报')
  assert.equal(state.timeline.value?.entries[0]?.kind, 'status')
  assert.match(state.error.value, /正在运行/)
  assert.equal(state.selected.value?.status, 'PENDING')
})
