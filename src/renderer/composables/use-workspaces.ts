import { ref } from 'vue'
import type { Workspace } from '../../shared/domain-types'
import type { JarvisApi } from '../../shared/ipc-contracts'

type WorkspaceApi = Pick<JarvisApi, 'listWorkspaces' | 'selectWorkspace'>

export function useWorkspaces(api: WorkspaceApi) {
  const workspaces = ref<Workspace[]>([])
  const pending = ref(true)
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

  const load = () =>
    run(async () => {
      workspaces.value = await api.listWorkspaces()
    }, '读取工作区失败。')

  const add = () =>
    run(async () => {
      if (await api.selectWorkspace()) workspaces.value = await api.listWorkspaces()
    }, '保存工作区失败，请重新选择目录。')

  return { workspaces, pending, error, load, add }
}
