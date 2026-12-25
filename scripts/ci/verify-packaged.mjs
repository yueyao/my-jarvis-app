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

  // ADR-0003: main pre-warms the Agent host as a utilityProcess. Find it, kill it from
  // outside the app, and check that the window and IPC keep working.
  const findHost = () =>
    app.evaluate(({ app: electronApp }) =>
      electronApp
        .getAppMetrics()
        // fork()'s serviceName option is reported as the metric's name.
        .find((metric) => metric.type === 'Utility' && metric.name === 'My Jarvis Agent Host')
    )
  let host
  for (let attempt = 0; attempt < 50 && !host; attempt += 1) {
    host = await findHost()
    if (!host) await new Promise((done) => setTimeout(done, 200))
  }
  assert.ok(host, 'The packaged app did not start the Agent host')
  process.kill(host.pid, 'SIGKILL')
  for (let attempt = 0; attempt < 50 && (await findHost()); attempt += 1) {
    await new Promise((done) => setTimeout(done, 200))
  }
  assert.equal(await findHost(), undefined, 'The Agent host is still running after SIGKILL')
  assert.deepEqual(
    (await reopened.evaluate(() => window.jarvisApi.listWorkspaces())).map((entry) => entry.path),
    [workspace]
  )
  await reopened.screenshot({ path: join(evidence, '03-after-host-kill.png') })
  console.log('Packaged app started the Agent host and stayed usable after it was killed.')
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
