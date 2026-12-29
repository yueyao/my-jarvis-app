export interface Workspace {
  id: string
  path: string
  createdAt: string
}

export const taskStatuses = [
  'PENDING',
  'RUNNING',
  'PAUSED',
  'AWAITING_APPROVAL',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'FAILED'
] as const

export type TaskStatus = (typeof taskStatuses)[number]

export interface Task {
  id: string
  workspaceId: string
  status: TaskStatus
  template: 'weekly_report' | 'meeting_followup'
  request: string
  createdAt: string
}

export interface TaskEvent {
  taskId: string
  sequence: number
  type: string
  payload: unknown
  createdAt: string
}
