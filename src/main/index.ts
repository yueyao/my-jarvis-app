import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createConsentRepository } from '../core/storage/consent-repo'
import { openDatabase } from '../core/storage/db'
import { createWorkspaceRepository } from '../core/storage/workspace-repo'
import { registerConsentIpc } from './ipc/consent.ipc'
import { registerSettingsIpc } from './ipc/settings.ipc'
import { registerWorkspaceIpc } from './ipc/workspace.ipc'
import { logStartupError } from './security/log-sanitizer'
import { createSecretStore } from './security/secret-store'

const outputDirectory = dirname(fileURLToPath(import.meta.url))
const developmentUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const rendererUrl = developmentUrl
  ? new URL(developmentUrl).href
  : pathToFileURL(join(outputDirectory, '../renderer/index.html')).href

let window: BrowserWindow | null = null

async function openWindow() {
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 620,
    minWidth: 440,
    minHeight: 360,
    webPreferences: {
      preload: join(outputDirectory, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window = mainWindow
  mainWindow.on('closed', () => {
    window = null
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())
  await mainWindow.loadURL(rendererUrl)
}

function reportStartupError(error: unknown) {
  logStartupError(error)
  dialog.showErrorBox('My Jarvis', '无法启动工作台。请查看开发终端中的错误信息。')
  app.quit()
}

app
  .whenReady()
  .then(async () => {
    const db = openDatabase(join(app.getPath('userData'), 'jarvis.sqlite'))
    app.once('will-quit', () => db.close())
    registerWorkspaceIpc(() => window, rendererUrl, createWorkspaceRepository(db))
    const secrets = createSecretStore(
      safeStorage,
      join(app.getPath('userData'), 'secrets', 'deepseek-api-key.bin')
    )
    registerSettingsIpc(ipcMain, () => window, rendererUrl, secrets)
    registerConsentIpc(ipcMain, () => window, rendererUrl, createConsentRepository(db))
    app.on('activate', () => {
      if (!window) openWindow().catch(reportStartupError)
    })
    await openWindow()
  })
  .catch(reportStartupError)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
