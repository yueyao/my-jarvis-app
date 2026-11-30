import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const macDirectory = process.arch === 'x64' ? 'mac' : `mac-${process.arch}`
const executablePath = resolve('dist', macDirectory, 'My Jarvis.app/Contents/MacOS/My Jarvis')
const evidence = resolve('dist/verification')
const directory = await mkdtemp(join(await realpath(tmpdir()), 'jarvis-smoke-'))
const workspace = join(directory, '示例工作区')
const args = [`--user-data-dir=${join(directory, 'profile')}`]
let app

try {
  await mkdir(workspace)
  await mkdir(evidence, { recursive: true })
  app = await electron.launch({ executablePath, args })
  const page = await app.firstWindow({ timeout: 30_000 })
  page.setDefaultTimeout(15_000)
  await page.getByRole('heading', { name: '工作区' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.jarvisApi.listWorkspaces()), [])
  await page.screenshot({ path: join(evidence, '01-initial.png') })

  // Substitute only the native picker. The button, IPC and SQLite use the production path.
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, workspace)
  await page.getByRole('button', { name: '选择目录' }).click()
  await page
    .getByRole('list', { name: '已授权目录' })
    .getByText(workspace, { exact: true })
    .waitFor()
  await app.close()
  app = undefined

  app = await electron.launch({ executablePath, args })
  const reopened = await app.firstWindow({ timeout: 30_000 })
  reopened.setDefaultTimeout(15_000)
  await reopened
    .getByRole('list', { name: '已授权目录' })
    .getByText(workspace, { exact: true })
    .waitFor()
  const saved = await reopened.evaluate(() => window.jarvisApi.listWorkspaces())
  assert.deepEqual(
    saved.map((entry) => entry.path),
    [workspace]
  )
  await reopened.screenshot({ path: join(evidence, '02-reopened.png') })
  console.log('Packaged app restored the workspace after restarting with the same profile.')
} catch (error) {
  await app
    ?.windows()[0]
    ?.screenshot({ path: join(evidence, 'failure.png'), timeout: 3000 })
    .catch(() => {})
  throw error
} finally {
  try {
    await app?.close()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
