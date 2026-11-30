import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'

// Accept privileged IPC only from the main frame of the app window at the expected URL.
export function requireTrustedWindow(
  window: BrowserWindow | null,
  event: IpcMainInvokeEvent,
  rendererUrl: string
): BrowserWindow {
  const frame = event.senderFrame
  if (
    !window ||
    window.isDestroyed() ||
    event.sender !== window.webContents ||
    !frame ||
    frame !== window.webContents.mainFrame ||
    frame.url !== rendererUrl
  ) {
    throw new Error('Untrusted IPC request')
  }
  return window
}
