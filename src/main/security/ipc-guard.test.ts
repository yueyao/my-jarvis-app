import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { requireTrustedWindow } from './ipc-guard.ts'

const rendererUrl = 'file:///synthetic/out/renderer/index.html'

function fakeWindow({ destroyed = false } = {}) {
  const mainFrame = { url: rendererUrl }
  const webContents = { mainFrame }
  const window = { webContents, isDestroyed: () => destroyed } as unknown as BrowserWindow
  return { window, webContents, mainFrame }
}

const fakeEvent = (sender: unknown, senderFrame: unknown) =>
  ({ sender, senderFrame }) as unknown as IpcMainInvokeEvent

test('accepts the main frame of the app window at the renderer URL', () => {
  const { window, webContents, mainFrame } = fakeWindow()
  assert.equal(requireTrustedWindow(window, fakeEvent(webContents, mainFrame), rendererUrl), window)
})

test('rejects requests without a live app window', () => {
  const { webContents, mainFrame } = fakeWindow()
  const event = fakeEvent(webContents, mainFrame)
  assert.throws(() => requireTrustedWindow(null, event, rendererUrl), /Untrusted IPC request/)
  const destroyed = fakeWindow({ destroyed: true })
  assert.throws(
    () =>
      requireTrustedWindow(
        destroyed.window,
        fakeEvent(destroyed.webContents, destroyed.mainFrame),
        rendererUrl
      ),
    /Untrusted IPC request/
  )
})

test('rejects other web contents, subframes, missing frames and navigated frames', () => {
  const { window, webContents, mainFrame } = fakeWindow()
  const other = fakeWindow()
  const untrusted = [
    fakeEvent(other.webContents, other.mainFrame),
    fakeEvent(webContents, { url: rendererUrl }),
    fakeEvent(webContents, null)
  ]
  for (const event of untrusted) {
    assert.throws(() => requireTrustedWindow(window, event, rendererUrl), /Untrusted IPC request/)
  }
  mainFrame.url = 'https://synthetic.example/'
  assert.throws(
    () => requireTrustedWindow(window, fakeEvent(webContents, mainFrame), rendererUrl),
    /Untrusted IPC request/
  )
})
