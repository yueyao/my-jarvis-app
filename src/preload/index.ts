import { contextBridge, ipcRenderer } from 'electron'
import { workspaceChannels } from '../shared/ipc-channels'
import type { JarvisApi } from '../shared/ipc-contracts'

const api = {
  listWorkspaces: () => ipcRenderer.invoke(workspaceChannels.list),
  selectWorkspace: () => ipcRenderer.invoke(workspaceChannels.select)
} satisfies JarvisApi

contextBridge.exposeInMainWorld('jarvisApi', api)
