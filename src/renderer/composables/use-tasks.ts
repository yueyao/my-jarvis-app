import { computed, ref } from 'vue'
import type { TemplateId } from '../../shared/agent-templates.ts'
import type { Task, TaskEvent } from '../../shared/domain-types.ts'
import type { JarvisApi } from '../../shared/ipc-contracts.ts'
import { projectTimeline } from './timeline.ts'

type TaskApi = Pick<JarvisApi, 'listTasks' | 'createTask' | 'listTaskEvents' | 'startTask'>
const startFailure = '无法启动任务。请确认已授权发送并配置了 API Key。'
function failureMessage(cause: unknown, fallback: string) {
  if (cause instanceof Error && cause.message.endsWith('Agent host unavailable: busy')) {
    return '已有任务正在运行。请在任务结束后点击“启动任务”。'
  }
  return fallback
}

// Events remain authoritative. Request versions prevent late responses from replacing
// the current workspace, selection or a newer refresh.
export function useTasks(api: TaskApi) {
  const tasks = ref<Task[]>([])
  const selectedId = ref<string | null>(null)
  const events = ref<TaskEvent[]>([])
  const pending = ref(false)
  const starting = ref(false)
  const error = ref('')
  let workspace: string | null = null
  let epoch = 0
  let listVersion = 0
  let eventVersion = 0
  let foregroundVersion = 0

  const selected = computed(() => tasks.value.find((task) => task.id === selectedId.value) ?? null)
  const timeline = computed(() =>
    selected.value ? projectTimeline(selected.value, events.value) : null
  )

  function enterWorkspace(workspaceId: string) {
    if (workspace === workspaceId) return
    workspace = workspaceId
    epoch += 1
    listVersion += 1
    eventVersion += 1
    pending.value = false
    tasks.value = []
    selectedId.value = null
    events.value = []
    error.value = ''
  }

  async function guarded(action: () => Promise<void>, failure: string) {
    const scope = epoch
    const version = ++foregroundVersion
    pending.value = true
    error.value = ''
    try {
      await action()
    } catch (cause) {
      if (scope === epoch && version === foregroundVersion)
        error.value = failureMessage(cause, failure)
    } finally {
      if (scope === epoch && version === foregroundVersion) pending.value = false
    }
  }

  async function loadEvents(taskId: string) {
    const version = ++eventVersion
    const scope = epoch
    const loaded = await api.listTaskEvents(taskId)
    if (scope === epoch && version === eventVersion && selectedId.value === taskId) {
      events.value = loaded
    }
  }

  function choose(taskId: string | null) {
    selectedId.value = taskId
    events.value = []
    eventVersion += 1
  }

  function load(workspaceId: string) {
    enterWorkspace(workspaceId)
    const scope = epoch
    const version = ++listVersion
    return guarded(async () => {
      const loaded = await api.listTasks(workspaceId)
      if (scope !== epoch || version !== listVersion) return
      tasks.value = loaded
      choose(tasks.value[0]?.id ?? null)
      if (selectedId.value) await loadEvents(selectedId.value)
    }, '读取任务失败。')
  }

  function select(taskId: string) {
    if (!tasks.value.some((task) => task.id === taskId)) return Promise.resolve()
    choose(taskId)
    return guarded(() => loadEvents(taskId), '读取时间线失败。')
  }

  async function dispatch(action: () => Promise<void>) {
    if (starting.value) return
    starting.value = true
    try {
      await guarded(action, startFailure)
    } finally {
      starting.value = false
    }
  }

  function submit(workspaceId: string, template: TemplateId, request: string) {
    enterWorkspace(workspaceId)
    const scope = epoch
    return dispatch(async () => {
      const task = await api.createTask({ workspaceId, template, request })
      if (scope === epoch) {
        listVersion += 1
        tasks.value = [task, ...tasks.value.filter((entry) => entry.id !== task.id)]
        choose(task.id)
      }
      try {
        await api.startTask(task.id)
      } finally {
        // A refused start still has a persisted creation event and can be retried.
        if (scope === epoch && selectedId.value === task.id) {
          await loadEvents(task.id).catch(() => {
            if (scope === epoch && selectedId.value === task.id) error.value = '读取时间线失败。'
          })
        }
      }
    })
  }

  function start(taskId: string) {
    if (!tasks.value.some((task) => task.id === taskId && task.status === 'PENDING')) {
      return Promise.resolve()
    }
    return dispatch(() => api.startTask(taskId))
  }

  /** Each push re-reads stored state. Only the latest request can publish it. */
  async function refresh(taskId: string, workspaceId: string) {
    if (workspace !== workspaceId || !tasks.value.some((task) => task.id === taskId)) return
    const scope = epoch
    const version = ++listVersion
    try {
      const loaded = await api.listTasks(workspaceId)
      if (scope !== epoch || version !== listVersion) return
      tasks.value = loaded
      if (selectedId.value) await loadEvents(selectedId.value)
    } catch {
      if (scope === epoch && version === listVersion) error.value = '刷新时间线失败。'
    }
  }

  return {
    tasks,
    selected,
    timeline,
    pending,
    starting,
    error,
    load,
    select,
    submit,
    start,
    refresh
  }
}
