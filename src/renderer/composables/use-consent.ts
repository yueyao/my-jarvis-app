import { ref } from 'vue'
import { disclosureVersion, type ConsentState, type ConsentStatus } from '../../shared/consent.ts'
import type { JarvisApi } from '../../shared/ipc-contracts'

type ConsentApi = Pick<JarvisApi, 'getConsentStatus' | 'grantConsent' | 'revokeConsent'>

export function useConsent(api: ConsentApi) {
  const states = ref<Record<string, ConsentState>>({})
  // The workspace whose disclosure is open for review, if any.
  const reviewing = ref<string | null>(null)
  const pending = ref(false)
  const error = ref('')

  async function run(action: () => Promise<void>, failure: string) {
    pending.value = true
    error.value = ''
    try {
      await action()
    } catch {
      error.value = failure
    } finally {
      pending.value = false
    }
  }

  const apply = ({ workspaceId, state }: ConsentStatus) => {
    states.value = { ...states.value, [workspaceId]: state }
  }

  const load = (workspaceIds: readonly string[]) =>
    run(async () => {
      const statuses = await Promise.all(workspaceIds.map((id) => api.getConsentStatus(id)))
      states.value = Object.fromEntries(
        statuses.map(({ workspaceId, state }) => [workspaceId, state])
      )
    }, '读取发送授权状态失败。')

  function review(workspaceId: string) {
    error.value = ''
    reviewing.value = workspaceId
  }

  function cancel() {
    reviewing.value = null
  }

  async function confirm() {
    const workspaceId = reviewing.value
    if (!workspaceId) return
    await run(async () => {
      apply(await api.grantConsent({ workspaceId, disclosureVersion }))
      reviewing.value = null
    }, '授权失败，请重试。')
  }

  const revoke = (workspaceId: string) =>
    run(async () => apply(await api.revokeConsent(workspaceId)), '撤销授权失败，请重试。')

  return { states, reviewing, pending, error, load, review, cancel, confirm, revoke }
}
