import type { ApprovalRequest } from '../../shared/delivery'
import type { CreateTaskInput } from '../../shared/ipc-contracts'

export const listTasks = (workspaceId: string) => window.jarvisApi.listTasks(workspaceId)
export const createTask = (request: CreateTaskInput) => window.jarvisApi.createTask(request)
export const listTaskEvents = (taskId: string) => window.jarvisApi.listTaskEvents(taskId)
export const startTask = (taskId: string) => window.jarvisApi.startTask(taskId)

/** Main pushes `task:changed` whenever a committed event lands. */
export const onTaskChanged = (listener: (taskId: string) => void) =>
  window.jarvisApi.events.onTaskChanged(listener)

export const locateSource = (taskId: string, label: string) =>
  window.jarvisApi.locateSource({ taskId, label })

export const decideDraft = (request: ApprovalRequest) => window.jarvisApi.decideDraft(request)
