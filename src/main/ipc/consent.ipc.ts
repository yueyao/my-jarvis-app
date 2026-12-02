import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import type { createConsentRepository } from '../../core/storage/consent-repo'
import { grantConsentSchema, workspaceIdSchema } from '../../shared/consent.ts'
import { consentChannels } from '../../shared/ipc-channels.ts'
import { requireTrustedWindow } from '../security/ipc-guard.ts'

// Register consent handlers. ipcMain is injected so the handlers can be tested without Electron.
export function registerConsentIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  consents: ReturnType<typeof createConsentRepository>
) {
  const requireWindow = (event: IpcMainInvokeEvent) =>
    requireTrustedWindow(getWindow(), event, rendererUrl)
  const parseWorkspaceId = (payload: unknown) => {
    const id = workspaceIdSchema.safeParse(payload)
    if (!id.success) throw new Error('Invalid workspace ID')
    return id.data
  }

  ipcMain.handle(consentChannels.status, (event, payload: unknown) => {
    requireWindow(event)
    return consents.status(parseWorkspaceId(payload))
  })
  ipcMain.handle(consentChannels.grant, (event, payload: unknown) => {
    requireWindow(event)
    const request = grantConsentSchema.safeParse(payload)
    if (!request.success) throw new Error('Invalid consent request')
    return consents.grant(request.data.workspaceId, request.data.disclosureVersion)
  })
  ipcMain.handle(consentChannels.revoke, (event, payload: unknown) => {
    requireWindow(event)
    return consents.revoke(parseWorkspaceId(payload))
  })
}
