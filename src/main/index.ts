import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHostSupervisor } from '../core/agent/host-supervisor'
import { createConsentRepository } from '../core/storage/consent-repo'
import { openDatabase } from '../core/storage/db'
import { createWorkspaceRepository } from '../core/storage/workspace-repo'
import { registerConsentIpc } from './ipc/consent.ipc'
import { registerSettingsIpc } from './ipc/settings.ipc'
import { launchAgentHost } from './agent-host/launch'
import { registerWorkspaceIpc } from './ipc/workspace.ipc'
import {
  logAgentHostCrash,
  logAgentHostUnavailable,
  logStartupError
} from './security/log-sanitizer'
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
    const databaseFile = join(app.getPath('userData'), 'jarvis.sqlite')
    const db = openDatabase(databaseFile)
    // ADR-0003: the Agent runs in its own process with its own connection to the same
    // database. Its messages reach the renderer once the timeline lands in week 4.
    const agentHost = createHostSupervisor({
      spawn: () => launchAgentHost(databaseFile),
      onMessage: () => undefined,
      onCrash: logAgentHostCrash
    })
    app.once('will-quit', () => {
      agentHost.shutdown()
      db.close()
    })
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
    // Warm the host so the first task does not pay for process start-up.
    agentHost.ensureStarted().catch(logAgentHostUnavailable)
  })
  .catch(reportStartupError)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
