import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { canonicalizeWorkspace } from '../../core/delivery/path-guard'
import type { createWorkspaceRepository } from '../../core/storage/workspace-repo'
import { workspaceChannels } from '../../shared/ipc-channels'
import { requireTrustedWindow } from '../security/ipc-guard'

export function registerWorkspaceIpc(
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  workspaces: ReturnType<typeof createWorkspaceRepository>
) {
  const requireWindow = (event: IpcMainInvokeEvent) =>
    requireTrustedWindow(getWindow(), event, rendererUrl)

  ipcMain.handle(workspaceChannels.list, (event) => {
    requireWindow(event)
    return workspaces.list()
  })
  ipcMain.handle(workspaceChannels.select, async (event) => {
    const window = requireWindow(event)
    const result = await dialog.showOpenDialog(window, {
      title: '选择工作区',
      properties: ['openDirectory']
    })
    const [directory] = result.filePaths
    if (result.canceled || !directory) return null
    requireWindow(event)
    return workspaces.save(canonicalizeWorkspace(directory))
  })
}
