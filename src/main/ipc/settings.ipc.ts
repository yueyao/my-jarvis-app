import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import { apiKeySchema } from '../../shared/api-key.ts'
import { settingsChannels } from '../../shared/ipc-channels.ts'
import { requireTrustedWindow } from '../security/ipc-guard.ts'
import type { SecretStore } from '../security/secret-store'

// Register API key handlers. ipcMain is injected so the handlers can be tested under Node.
export function registerSettingsIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  secrets: SecretStore
) {
  const requireWindow = (event: IpcMainInvokeEvent) =>
    requireTrustedWindow(getWindow(), event, rendererUrl)

  ipcMain.handle(settingsChannels.apiKeyStatus, (event) => {
    requireWindow(event)
    return secrets.status()
  })
  ipcMain.handle(settingsChannels.saveApiKey, (event, payload: unknown) => {
    requireWindow(event)
    const key = apiKeySchema.safeParse(payload)
    // Never echo the payload: it may be a key.
    if (!key.success) throw new Error('Invalid API key')
    return secrets.save(key.data)
  })
  ipcMain.handle(settingsChannels.clearApiKey, (event) => {
    requireWindow(event)
    return secrets.clear()
  })
}
