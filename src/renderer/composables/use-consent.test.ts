import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ConsentStatus, GrantConsentRequest } from '../../shared/consent'
import { useConsent } from './use-consent.ts'

const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'

function fakeApi() {
  return {
    grants: [] as GrantConsentRequest[],
    getConsentStatus: (workspaceId: string): Promise<ConsentStatus> =>
      Promise.resolve({ workspaceId, state: workspaceId === first ? 'granted' : 'missing' }),
    grantConsent(request: GrantConsentRequest): Promise<ConsentStatus> {
      this.grants.push(request)
      return Promise.resolve({ workspaceId: request.workspaceId, state: 'granted' })
    },
    revokeConsent: (workspaceId: string): Promise<ConsentStatus> =>
      Promise.resolve({ workspaceId, state: 'revoked' })
  }
}

test('loads the consent state of every workspace', async () => {
  const state = useConsent(fakeApi())
  await state.load([first, second])
  assert.deepEqual(state.states.value, { [first]: 'granted', [second]: 'missing' })
  assert.equal(state.pending.value, false)
})

test('grants the current disclosure only after review and closes the dialog', async () => {
  const api = fakeApi()
  const state = useConsent(api)
  await state.load([second])

  await state.confirm()
  assert.deepEqual(api.grants, [], 'nothing to confirm without a review')

  state.review(second)
  assert.equal(state.reviewing.value, second)
  await state.confirm()
  assert.deepEqual(api.grants, [{ workspaceId: second, disclosureVersion: 1 }])
  assert.equal(state.states.value[second], 'granted')
  assert.equal(state.reviewing.value, null)
})

test('cancelling a review records nothing', () => {
  const api = fakeApi()
  const state = useConsent(api)
  state.review(second)
  state.cancel()
  assert.equal(state.reviewing.value, null)
  assert.deepEqual(api.grants, [])
})

test('keeps the dialog open with a generic error when granting fails', async () => {
  const state = useConsent({
    ...fakeApi(),
    grantConsent: () => Promise.reject(new Error('synthetic /private/path detail'))
  })
  state.review(second)
  await state.confirm()
  assert.equal(state.reviewing.value, second)
  assert.equal(state.error.value, '授权失败，请重试。')

  state.review(second)
  assert.equal(state.error.value, '', 'reopening the review clears the error')
})

test('revokes consent and reports load failures', async () => {
  const state = useConsent(fakeApi())
  await state.load([first])
  await state.revoke(first)
  assert.equal(state.states.value[first], 'revoked')

  const failing = useConsent({
    ...fakeApi(),
    getConsentStatus: () => Promise.reject(new Error('synthetic failure'))
  })
  await failing.load([first])
  assert.equal(failing.error.value, '读取发送授权状态失败。')
  assert.deepEqual(failing.states.value, {})
})
