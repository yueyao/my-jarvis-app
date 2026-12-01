import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { createConsentRepository } from '../../core/storage/consent-repo.ts'
import { openDatabase } from '../../core/storage/db.ts'
import { createWorkspaceRepository } from '../../core/storage/workspace-repo.ts'
import { consentChannels } from '../../shared/ipc-channels.ts'
import { registerConsentIpc } from './consent.ipc.ts'

const rendererUrl = 'file:///synthetic/out/renderer/index.html'
type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function setup(t: TestContext) {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const workspaceId = createWorkspaceRepository(db).save('/synthetic/workspace').id
  const consents = createConsentRepository(db)
  const handlers = new Map<string, Handler>()
  const ipcMain = { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) }
  const mainFrame = { url: rendererUrl }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  registerConsentIpc(ipcMain, () => window, rendererUrl, consents)

  const invoke = (channel: string, sender: unknown, payload?: unknown) => {
    const handler = handlers.get(channel)
    assert.ok(handler, `no handler for ${channel}`)
    return handler({ sender, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent, payload)
  }
  return {
    workspaceId,
    consents,
    handlers,
    trusted: (channel: string, payload?: unknown) => invoke(channel, webContents, payload),
    untrusted: (channel: string, payload?: unknown) =>
      invoke(channel, { mainFrame: { url: rendererUrl } }, payload)
  }
}

test('registers every consent channel', (t) => {
  const { handlers } = setup(t)
  assert.deepEqual([...handlers.keys()].sort(), Object.values(consentChannels).sort())
})

test('reports, grants and revokes consent for the app window', (t) => {
  const { workspaceId, trusted } = setup(t)

  assert.deepEqual(trusted(consentChannels.status, workspaceId), { workspaceId, state: 'missing' })
  assert.deepEqual(trusted(consentChannels.grant, { workspaceId, disclosureVersion: 1 }), {
    workspaceId,
    state: 'granted'
  })
  assert.deepEqual(trusted(consentChannels.revoke, workspaceId), { workspaceId, state: 'revoked' })
})

test('rejects every channel from an untrusted sender without recording consent', (t) => {
  const { workspaceId, consents, untrusted } = setup(t)
  const grant = { workspaceId, disclosureVersion: 1 }

  assert.throws(() => untrusted(consentChannels.status, workspaceId), /Untrusted IPC request/)
  assert.throws(() => untrusted(consentChannels.grant, grant), /Untrusted IPC request/)
  assert.throws(() => untrusted(consentChannels.revoke, workspaceId), /Untrusted IPC request/)
  assert.equal(consents.status(workspaceId).state, 'missing')
})

test('rejects malformed payloads', (t) => {
  const { workspaceId, consents, trusted } = setup(t)

  for (const payload of [undefined, 42, '../workspace', { workspaceId }]) {
    assert.throws(() => trusted(consentChannels.status, payload), /Invalid workspace ID/)
    assert.throws(() => trusted(consentChannels.revoke, payload), /Invalid workspace ID/)
  }
  const grants = [
    undefined,
    workspaceId,
    { workspaceId },
    { workspaceId, disclosureVersion: 0 },
    { workspaceId, disclosureVersion: 2 },
    { workspaceId: 'not-a-uuid', disclosureVersion: 1 },
    { workspaceId, disclosureVersion: 1, extra: true }
  ]
  for (const [index, payload] of grants.entries()) {
    assert.throws(
      () => trusted(consentChannels.grant, payload),
      /Invalid consent request/,
      `grant payload #${index}`
    )
  }
  assert.equal(consents.status(workspaceId).state, 'missing')
})
