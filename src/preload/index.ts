import { contextBridge, ipcRenderer } from 'electron'
import {
  approvalChannels,
  consentChannels,
  settingsChannels,
  taskChannels,
  sourceChannels,
  workspaceChannels
} from '../shared/ipc-channels'
import type { JarvisApi } from '../shared/ipc-contracts'

const api = {
  listWorkspaces: () => ipcRenderer.invoke(workspaceChannels.list),
  selectWorkspace: () => ipcRenderer.invoke(workspaceChannels.select),
  getApiKeyStatus: () => ipcRenderer.invoke(settingsChannels.apiKeyStatus),
  saveApiKey: (key) => ipcRenderer.invoke(settingsChannels.saveApiKey, key),
  clearApiKey: () => ipcRenderer.invoke(settingsChannels.clearApiKey),
  getConsentStatus: (workspaceId) => ipcRenderer.invoke(consentChannels.status, workspaceId),
  grantConsent: (request) => ipcRenderer.invoke(consentChannels.grant, request),
  revokeConsent: (workspaceId) => ipcRenderer.invoke(consentChannels.revoke, workspaceId),
  listTasks: (workspaceId) => ipcRenderer.invoke(taskChannels.list, workspaceId),
  createTask: (request) => ipcRenderer.invoke(taskChannels.create, request),
  decideDraft: (request) => ipcRenderer.invoke(approvalChannels.decide, request),
  locateSource: (request) => ipcRenderer.invoke(sourceChannels.locate, request),
  listTaskEvents: (taskId) => ipcRenderer.invoke(taskChannels.events, taskId),
  startTask: (taskId) => ipcRenderer.invoke(taskChannels.start, taskId),
  events: {
    onTaskChanged(listener) {
      // The renderer never sees ipcRenderer; it gets one narrow subscription instead.
      const handler = (_event: unknown, taskId: unknown) => {
        if (typeof taskId === 'string') listener(taskId)
      }
      ipcRenderer.on(taskChannels.changed, handler)
      return () => ipcRenderer.removeListener(taskChannels.changed, handler)
    }
  }
} satisfies JarvisApi

contextBridge.exposeInMainWorld('jarvisApi', api)
