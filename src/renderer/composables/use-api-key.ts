import { ref } from 'vue'
import { apiKeySchema, type ApiKeyStatus } from '../../shared/api-key.ts'
import type { JarvisApi } from '../../shared/ipc-contracts'

type ApiKeyApi = Pick<JarvisApi, 'getApiKeyStatus' | 'saveApiKey' | 'clearApiKey'>

export function useApiKey(api: ApiKeyApi) {
  const status = ref<ApiKeyStatus | null>(null)
  const draft = ref('')
  const pending = ref(true)
  const error = ref('')

  async function run(action: () => Promise<ApiKeyStatus>, failure: string) {
    pending.value = true
    error.value = ''
    try {
      status.value = await action()
    } catch {
      error.value = failure
    } finally {
      pending.value = false
    }
  }

  const load = () => run(() => api.getApiKeyStatus(), '读取 API Key 状态失败。')

  async function save() {
    const key = apiKeySchema.safeParse(draft.value.trim())
    if (!key.success) {
      error.value = 'API Key 格式不正确，请检查是否完整复制。'
      return
    }
    await run(() => api.saveApiKey(key.data), '保存 API Key 失败。')
    // Drop the plaintext from renderer state as soon as it is handed over.
    if (!error.value) draft.value = ''
  }

  const clear = () => run(() => api.clearApiKey(), '清除 API Key 失败。')

  return { status, draft, pending, error, load, save, clear }
}
