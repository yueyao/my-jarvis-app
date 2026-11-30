import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { canonicalizeWorkspace } from '../../core/delivery/path-guard'
import type { createWorkspaceRepository } from '../../core/storage/workspace-repo'
import { workspaceChannels } from '../../shared/ipc-channels'

export function registerWorkspaceIpc(
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  workspaces: ReturnType<typeof createWorkspaceRepository>
) {
  function requireWindow(event: IpcMainInvokeEvent): BrowserWindow {
    const window = getWindow()
    const frame = event.senderFrame
    if (
      !window ||
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      !frame ||
      frame !== window.webContents.mainFrame ||
      frame.url !== rendererUrl
    ) {
      throw new Error('Untrusted workspace request')
    }
    return window
  }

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
