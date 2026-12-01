import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ApiKeyStatus } from '../../shared/api-key'
import { useApiKey } from './use-api-key.ts'

const configured: ApiKeyStatus = { state: 'configured', lastFour: '-key' }
const missing: ApiKeyStatus = { state: 'missing' }

function fakeApi(status: ApiKeyStatus = missing) {
  return {
    saved: [] as string[],
    getApiKeyStatus: () => Promise.resolve(status),
    saveApiKey(key: string) {
      this.saved.push(key)
      return Promise.resolve(configured)
    },
    clearApiKey: () => Promise.resolve(missing)
  }
}

test('loads the status and clears the pending state', async () => {
  const state = useApiKey(fakeApi(configured))
  assert.equal(state.pending.value, true)
  await state.load()
  assert.deepEqual(state.status.value, configured)
  assert.equal(state.pending.value, false)
})

test('saves a trimmed key and drops the draft afterwards', async () => {
  const api = fakeApi()
  const state = useApiKey(api)
  state.draft.value = '  sk-synthetic-0000-test-key\n'

  await state.save()
  assert.deepEqual(api.saved, ['sk-synthetic-0000-test-key'])
  assert.deepEqual(state.status.value, configured)
  assert.equal(state.draft.value, '')
  assert.equal(state.error.value, '')
})

test('rejects a malformed key without calling the main process', async () => {
  const api = fakeApi()
  const state = useApiKey(api)
  state.draft.value = 'sk-has space'

  await state.save()
  assert.deepEqual(api.saved, [])
  assert.equal(state.error.value, 'API Key 格式不正确，请检查是否完整复制。')
  assert.equal(state.draft.value, 'sk-has space', 'keeps the draft so the user can fix it')
})

test('keeps the draft and hides the failure detail when saving fails', async () => {
  const state = useApiKey({
    ...fakeApi(),
    saveApiKey: () => Promise.reject(new Error('synthetic sk-secret detail'))
  })
  state.draft.value = 'sk-synthetic-0000-test-key'

  await state.save()
  assert.equal(state.error.value, '保存 API Key 失败。')
  assert.equal(state.draft.value, 'sk-synthetic-0000-test-key')
  assert.equal(state.pending.value, false)
})

test('clears the key and reports load failures', async () => {
  const state = useApiKey(fakeApi(configured))
  await state.load()
  await state.clear()
  assert.deepEqual(state.status.value, missing)

  const failing = useApiKey({
    ...fakeApi(),
    getApiKeyStatus: () => Promise.reject(new Error('synthetic failure'))
  })
  await failing.load()
  assert.equal(failing.error.value, '读取 API Key 状态失败。')
  assert.equal(failing.status.value, null)
})
