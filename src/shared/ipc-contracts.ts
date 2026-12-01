import type { ApiKeyStatus } from './api-key'
import type { Workspace } from './domain-types'

export interface JarvisApi {
  listWorkspaces(): Promise<Workspace[]>
  selectWorkspace(): Promise<Workspace | null>
  getApiKeyStatus(): Promise<ApiKeyStatus>
  saveApiKey(key: string): Promise<ApiKeyStatus>
  clearApiKey(): Promise<ApiKeyStatus>
}
