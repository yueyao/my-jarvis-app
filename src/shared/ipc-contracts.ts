import type { ApprovalRequest, ApprovalResult } from './delivery'
import type { ApiKeyStatus } from './api-key'
import type { ConsentStatus, GrantConsentRequest } from './consent'
import type { TemplateId } from './agent-templates'
import type { Task, TaskEvent, Workspace } from './domain-types'

export interface JarvisApi {
  listWorkspaces(): Promise<Workspace[]>
  selectWorkspace(): Promise<Workspace | null>
  getApiKeyStatus(): Promise<ApiKeyStatus>
  saveApiKey(key: string): Promise<ApiKeyStatus>
  clearApiKey(): Promise<ApiKeyStatus>
  getConsentStatus(workspaceId: string): Promise<ConsentStatus>
  grantConsent(request: GrantConsentRequest): Promise<ConsentStatus>
  revokeConsent(workspaceId: string): Promise<ConsentStatus>
  listTasks(workspaceId: string): Promise<Task[]>
  createTask(request: CreateTaskInput): Promise<Task>
  decideDraft(request: ApprovalRequest): Promise<ApprovalResult>
  locateSource(request: { taskId: string; label: string }): Promise<SourcePreview>
  listTaskEvents(taskId: string): Promise<TaskEvent[]>
  startTask(taskId: string): Promise<void>
  events: {
    /** Calls the listener with the ID of each task whose events changed; returns unsubscribe. */
    onTaskChanged(listener: (taskId: string) => void): () => void
  }
}

export interface CreateTaskInput {
  workspaceId: string
  template: TemplateId
  request: string
}

export interface SourcePreview {
  status: 'current' | 'changed' | 'missing'
  rows: { position: number; selected: boolean; text: string }[]
}
