import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHostSupervisor } from '../core/agent/host-supervisor'
import { createConsentRepository } from '../core/storage/consent-repo'
import { createTaskRepository } from '../core/storage/task-repo'
import { openDatabase } from '../core/storage/db'
import { createWorkspaceRepository } from '../core/storage/workspace-repo'
import { registerApprovalIpc } from './ipc/approval.ipc'
import { registerConsentIpc } from './ipc/consent.ipc'
import { registerSettingsIpc } from './ipc/settings.ipc'
import { registerSourceIpc } from './ipc/source.ipc'
import { registerTaskIpc } from './ipc/task.ipc'
import { launchAgentHost } from './agent-host/launch'
import { registerWorkspaceIpc } from './ipc/workspace.ipc'
import { taskChannels } from '../shared/ipc-channels'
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
    const workspaces = createWorkspaceRepository(db)
    const consents = createConsentRepository(db)
    // ADR-0003: the Agent runs in its own process with its own connection to the same
    // database. Every committed event wakes the renderer, which re-reads the stream.
    const agentHost = createHostSupervisor({
      spawn: () => launchAgentHost(databaseFile),
      onMessage: (message) => {
        // Week 4: the renderer re-reads the event stream for the task that changed.
        if (
          message.type === 'event' ||
          message.type === 'finished' ||
          (message.type === 'error' && message.taskId)
        ) {
          window?.webContents.send(taskChannels.changed, message.taskId)
        }
      },
      onCrash: logAgentHostCrash
    })
    app.once('will-quit', () => {
      agentHost.shutdown()
      db.close()
    })
    registerWorkspaceIpc(() => window, rendererUrl, workspaces)
    const secrets = createSecretStore(
      safeStorage,
      join(app.getPath('userData'), 'secrets', 'deepseek-api-key.bin')
    )
    registerSettingsIpc(ipcMain, () => window, rendererUrl, secrets)
    registerConsentIpc(ipcMain, () => window, rendererUrl, consents)
    const tasks = createTaskRepository(db)
    const notifyTaskChanged = (taskId: string) =>
      window?.webContents.send(taskChannels.changed, taskId)
    registerApprovalIpc(ipcMain, () => window, rendererUrl, db, notifyTaskChanged)
    registerSourceIpc(ipcMain, () => window, rendererUrl, tasks)
    registerTaskIpc(ipcMain, () => window, rendererUrl, {
      tasks,
      consents,
      host: agentHost,
      readApiKey: secrets.read,
      workspacePath: (workspaceId) =>
        workspaces.list().find((workspace) => workspace.id === workspaceId)?.path,
      notifyTaskChanged
    })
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
