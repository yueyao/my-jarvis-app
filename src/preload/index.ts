import { contextBridge, ipcRenderer } from 'electron'
import { consentChannels, settingsChannels, workspaceChannels } from '../shared/ipc-channels'
import type { JarvisApi } from '../shared/ipc-contracts'

const api = {
  listWorkspaces: () => ipcRenderer.invoke(workspaceChannels.list),
  selectWorkspace: () => ipcRenderer.invoke(workspaceChannels.select),
  getApiKeyStatus: () => ipcRenderer.invoke(settingsChannels.apiKeyStatus),
  saveApiKey: (key) => ipcRenderer.invoke(settingsChannels.saveApiKey, key),
  clearApiKey: () => ipcRenderer.invoke(settingsChannels.clearApiKey),
  getConsentStatus: (workspaceId) => ipcRenderer.invoke(consentChannels.status, workspaceId),
  grantConsent: (request) => ipcRenderer.invoke(consentChannels.grant, request),
  revokeConsent: (workspaceId) => ipcRenderer.invoke(consentChannels.revoke, workspaceId)
} satisfies JarvisApi

contextBridge.exposeInMainWorld('jarvisApi', api)
