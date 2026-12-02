import { contextBridge, ipcRenderer } from 'electron'
import { settingsChannels, workspaceChannels } from '../shared/ipc-channels'
import type { JarvisApi } from '../shared/ipc-contracts'

const api = {
  listWorkspaces: () => ipcRenderer.invoke(workspaceChannels.list),
  selectWorkspace: () => ipcRenderer.invoke(workspaceChannels.select),
  getApiKeyStatus: () => ipcRenderer.invoke(settingsChannels.apiKeyStatus),
  saveApiKey: (key) => ipcRenderer.invoke(settingsChannels.saveApiKey, key),
  clearApiKey: () => ipcRenderer.invoke(settingsChannels.clearApiKey)
} satisfies JarvisApi

contextBridge.exposeInMainWorld('jarvisApi', api)
