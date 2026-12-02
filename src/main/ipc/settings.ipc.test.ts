import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { settingsChannels } from '../../shared/ipc-channels.ts'
import { createSecretStore } from '../security/secret-store.ts'
import { registerSettingsIpc } from './settings.ipc.ts'

const rendererUrl = 'file:///synthetic/out/renderer/index.html'
const syntheticKey = 'sk-synthetic-0000-test-key'
type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-settings-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const secrets = createSecretStore(
    {
      isEncryptionAvailable: () => true,
      encryptString: (plainText) => Buffer.from(plainText, 'utf8').reverse(),
      decryptString: (encrypted) => Buffer.from(encrypted).reverse().toString('utf8')
    },
    join(directory, 'deepseek-api-key.bin')
  )
  const handlers = new Map<string, Handler>()
  const ipcMain = { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) }
  const mainFrame = { url: rendererUrl }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  registerSettingsIpc(ipcMain, () => window, rendererUrl, secrets)

  const invoke = (channel: string, sender: unknown, ...args: unknown[]) => {
    const handler = handlers.get(channel)
    assert.ok(handler, `no handler for ${channel}`)
    return handler({ sender, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent, ...args)
  }
  return {
    secrets,
    handlers,
    trusted: (channel: string, ...args: unknown[]) => invoke(channel, webContents, ...args),
    untrusted: (channel: string, ...args: unknown[]) =>
      invoke(channel, { mainFrame: { url: rendererUrl } }, ...args)
  }
}

test('registers every settings channel', (t) => {
  const { handlers } = setup(t)
  assert.deepEqual([...handlers.keys()].sort(), Object.values(settingsChannels).sort())
})

test('saves, reports and clears the key for the app window', (t) => {
  const { secrets, trusted } = setup(t)

  assert.deepEqual(trusted(settingsChannels.apiKeyStatus), { state: 'missing' })
  assert.deepEqual(trusted(settingsChannels.saveApiKey, syntheticKey), {
    state: 'configured',
    lastFour: '-key'
  })
  assert.equal(secrets.read(), syntheticKey)
  assert.deepEqual(trusted(settingsChannels.clearApiKey), { state: 'missing' })
})

test('rejects every channel from an untrusted sender without touching the key', (t) => {
  const { secrets, trusted, untrusted } = setup(t)
  trusted(settingsChannels.saveApiKey, syntheticKey)

  assert.throws(() => untrusted(settingsChannels.apiKeyStatus), /Untrusted IPC request/)
  assert.throws(() => untrusted(settingsChannels.saveApiKey, 'sk-other'), /Untrusted IPC request/)
  assert.throws(() => untrusted(settingsChannels.clearApiKey), /Untrusted IPC request/)
  assert.equal(secrets.read(), syntheticKey)
})

test('rejects invalid keys without echoing them', (t) => {
  const { secrets, trusted } = setup(t)
  const invalid = [
    undefined,
    42,
    { key: syntheticKey },
    '',
    'sk-has space',
    'sk-中文',
    'x'.repeat(257)
  ]

  for (const [index, payload] of invalid.entries()) {
    assert.throws(
      () => trusted(settingsChannels.saveApiKey, payload),
      (error) => error instanceof Error && error.message === 'Invalid API key',
      `invalid payload #${index}`
    )
  }
  assert.equal(secrets.read(), null)
})
