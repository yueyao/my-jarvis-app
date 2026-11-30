import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Workspace } from '../../shared/domain-types'
import { useWorkspaces } from './use-workspaces.ts'

const saved: Workspace = {
  id: 'synthetic-id',
  path: '/synthetic/workspace',
  createdAt: '2026-11-30T00:00:00.000Z'
}

test('loads workspaces and clears the pending state', async () => {
  const state = useWorkspaces({
    listWorkspaces: () => Promise.resolve([saved]),
    selectWorkspace: () => Promise.resolve(null)
  })
  assert.equal(state.pending.value, true)
  await state.load()
  assert.deepEqual(state.workspaces.value, [saved])
  assert.equal(state.pending.value, false)
  assert.equal(state.error.value, '')
})

test('shows a load error without exposing the failure detail', async () => {
  const state = useWorkspaces({
    listWorkspaces: () => Promise.reject(new Error('synthetic private path')),
    selectWorkspace: () => Promise.resolve(null)
  })
  await state.load()
  assert.equal(state.error.value, '读取工作区失败。')
  assert.equal(state.pending.value, false)
  assert.deepEqual(state.workspaces.value, [])
})

test('reloads the list only after a directory is chosen', async (context) => {
  const api = {
    listWorkspaces: () => Promise.resolve([saved]),
    selectWorkspace: (): Promise<Workspace | null> => Promise.resolve(null)
  }
  const list = context.mock.method(api, 'listWorkspaces')
  const state = useWorkspaces(api)

  await state.add()
  assert.equal(list.mock.callCount(), 0)
  assert.equal(state.pending.value, false)

  context.mock.method(api, 'selectWorkspace', () => Promise.resolve(saved))
  await state.add()
  assert.equal(list.mock.callCount(), 1)
  assert.deepEqual(state.workspaces.value, [saved])
})

test('reports a failed selection and clears the error on the next attempt', async (context) => {
  const api = {
    listWorkspaces: () => Promise.resolve([saved]),
    selectWorkspace: (): Promise<Workspace | null> =>
      Promise.reject(new Error('synthetic dialog failure'))
  }
  const state = useWorkspaces(api)
  await state.add()
  assert.equal(state.error.value, '保存工作区失败，请重新选择目录。')
  assert.equal(state.pending.value, false)

  context.mock.method(api, 'selectWorkspace', () => Promise.resolve(saved))
  await state.add()
  assert.equal(state.error.value, '')
  assert.deepEqual(state.workspaces.value, [saved])
})
