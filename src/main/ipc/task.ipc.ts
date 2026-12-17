import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import type { createHostSupervisor } from '../../core/agent/host-supervisor'
import type { createConsentRepository } from '../../core/storage/consent-repo'
import type { createTaskRepository } from '../../core/storage/task-repo'
import { createTaskInputSchema, taskIdSchema, workspaceIdSchema } from '../../shared/task-input.ts'
import { taskChannels } from '../../shared/ipc-channels.ts'
import { requireTrustedWindow } from '../security/ipc-guard.ts'

export interface TaskIpcDependencies {
  tasks: ReturnType<typeof createTaskRepository>
  consents: ReturnType<typeof createConsentRepository>
  host: Pick<ReturnType<typeof createHostSupervisor>, 'send' | 'ensureStarted'>
  /** Decrypts the API key in main; the plaintext never leaves it except to the host. */
  readApiKey(): string | null
  workspacePath(workspaceId: string): string | undefined
  /** Wakes the renderer so it re-reads the event stream. */
  notifyTaskChanged(taskId: string): void
}

export class TaskStartError extends Error {
  readonly code: 'consent_required' | 'api_key_missing' | 'unknown_workspace'

  constructor(code: TaskStartError['code']) {
    super(`Cannot start task: ${code}`)
    this.name = 'TaskStartError'
    this.code = code
  }
}

function requirePendingTask(dependencies: TaskIpcDependencies, taskId: string) {
  const task = dependencies.tasks.get(taskId)
  if (!task) throw new Error('Unknown task')
  if (task.status !== 'PENDING') throw new Error('Task is not pending')
  dependencies.consents.require(task.workspaceId)
  if (!task.request.trim()) throw new Error('Missing task request')
  return task
}

function startRequest(dependencies: TaskIpcDependencies, taskId: string) {
  const task = requirePendingTask(dependencies, taskId)
  const apiKey = dependencies.readApiKey()
  if (!apiKey) throw new TaskStartError('api_key_missing')
  const workspace = dependencies.workspacePath(task.workspaceId)
  if (!workspace) throw new TaskStartError('unknown_workspace')
  return {
    v: 1 as const,
    type: 'start' as const,
    taskId,
    workspace,
    template: task.template,
    request: task.request,
    apiKey
  }
}

// Handlers are injected with their dependencies so they can be tested without Electron.
export function registerTaskIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  dependencies: TaskIpcDependencies
) {
  const requireWindow = (event: IpcMainInvokeEvent) =>
    requireTrustedWindow(getWindow(), event, rendererUrl)

  ipcMain.handle(taskChannels.list, (event, payload: unknown) => {
    requireWindow(event)
    const workspaceId = workspaceIdSchema.safeParse(payload)
    if (!workspaceId.success) throw new Error('Invalid workspace ID')
    return dependencies.tasks.listByWorkspace(workspaceId.data)
  })

  ipcMain.handle(taskChannels.create, (event, payload: unknown) => {
    requireWindow(event)
    const input = createTaskInputSchema.safeParse(payload)
    if (!input.success) throw new Error('Invalid task request')
    if (!dependencies.workspacePath(input.data.workspaceId)) {
      throw new TaskStartError('unknown_workspace')
    }
    const task = dependencies.tasks.create(
      input.data.workspaceId,
      input.data.template,
      input.data.request
    )
    dependencies.notifyTaskChanged(task.id)
    return task
  })

  ipcMain.handle(taskChannels.events, (event, payload: unknown) => {
    requireWindow(event)
    const taskId = taskIdSchema.safeParse(payload)
    if (!taskId.success) throw new Error('Invalid task ID')
    return dependencies.tasks.listEvents(taskId.data)
  })

  ipcMain.handle(taskChannels.start, async (event, payload: unknown) => {
    requireWindow(event)
    const taskId = taskIdSchema.safeParse(payload)
    if (!taskId.success) throw new Error('Invalid task ID')
    requirePendingTask(dependencies, taskId.data)
    await dependencies.host.ensureStarted()
    // Startup yields to IPC, so recheck sender, task state, consent and credentials.
    requireWindow(event)
    await dependencies.host.send(startRequest(dependencies, taskId.data))
    dependencies.notifyTaskChanged(taskId.data)
  })
}
