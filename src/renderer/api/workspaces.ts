import type { JarvisApi } from '../../shared/ipc-contracts'

declare global {
  interface Window {
    jarvisApi: JarvisApi
  }
}

export const listWorkspaces = () => window.jarvisApi.listWorkspaces()
export const selectWorkspace = () => window.jarvisApi.selectWorkspace()
