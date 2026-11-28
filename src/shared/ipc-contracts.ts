import type { Workspace } from './domain-types'

export interface JarvisApi {
  listWorkspaces(): Promise<Workspace[]>
  selectWorkspace(): Promise<Workspace | null>
}
