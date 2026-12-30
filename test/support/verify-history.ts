// Local replay check after npm run pack:mac. The packaged app has no test entry
// point. Only a temporary, closed SQLite profile receives the saved event stream.
import './network-guard.ts'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron, type Page } from 'playwright-core'
import type { TaskEvent } from '../../src/shared/domain-types.ts'

const mac = process.arch === 'x64' ? 'mac' : `mac-${process.arch}`
const executablePath = resolve('dist', mac, 'My Jarvis.app/Contents/MacOS/My Jarvis')
const directory = await mkdtemp(join(await realpath(tmpdir()), 'jarvis-history-'))
const profile = join(directory, 'profile')
const workspace = join(directory, '示例工作区')
const request = '整理 Sundial 会议跟进'
const screenshot = resolve('dist/verification/meeting-evidence.png')

async function withWindow(check: (page: Page) => Promise<void>) {
  const app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`] })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await page.getByRole('heading', { name: '工作区' }).waitFor()
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
    }, workspace)
    await check(page)
  } finally {
    await app.close()
  }
}

async function submitWithoutConsent(page: Page) {
  await page.getByRole('button', { name: '选择目录' }).click()
  await page.getByRole('combobox', { name: '模板' }).selectOption('meeting_followup')
  await page.getByLabel('任务描述').fill(request)
  await page.getByRole('button', { name: '提交任务' }).click()
  await page.getByText('待启动', { exact: true }).waitFor()
  await page.getByRole('button', { name: '启动任务' }).waitFor()
  await page.getByText(request, { exact: true }).waitFor()
  assert.match(await page.getByRole('alert').innerText(), /授权发送/)
}

async function replayHistory() {
  const snapshot = new URL(
    '../../src/core/storage/run-task.electron.test.meeting-evidence.events.json',
    import.meta.url
  )
  const events = JSON.parse(await readFile(snapshot, 'utf8')) as TaskEvent[]
  const db = new DatabaseSync(join(profile, 'jarvis.sqlite'))
  try {
    const task = db
      .prepare('SELECT id, created_at FROM tasks WHERE status = ? AND template = ? AND request = ?')
      .get('PENDING', 'meeting_followup', request)
    assert.ok(task && typeof task.id === 'string' && typeof task.created_at === 'string')
    const append = db.prepare(
      'INSERT INTO task_events (task_id, sequence, type, payload, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    db.exec('BEGIN')
    for (const event of events.slice(1)) {
      append.run(
        task.id,
        event.sequence,
        event.type,
        JSON.stringify(event.payload),
        task.created_at
      )
    }
    db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run('AWAITING_APPROVAL', task.id)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

async function checkHistory(page: Page) {
  await page.getByText('待审批', { exact: true }).first().waitFor()
  await page.getByText('核对会议纪要', { exact: true }).waitFor()
  const review = page.getByRole('region', { name: '草稿与引用' })
  const table = review.getByRole('table', { name: '行动清单.csv' })
  await table.getByText('Casey', { exact: true }).waitFor()
  await table.getByText('2026-11-30', { exact: true }).waitFor()
  assert.equal(await review.locator('summary').count(), 3)
  await review.getByRole('button', { name: '查看引用 notes.md:L2' }).click()
  await review.getByText('The group approved a two-day test window.', { exact: true }).waitFor()
  assert.equal(await review.locator('summary:focus').innerText(), 'notes.md:L2')
  await page.keyboard.press('Enter')
  await review
    .getByText('The group approved a two-day test window.', { exact: true })
    .waitFor({ state: 'hidden' })
  await review
    .getByRole('table', { name: '行动清单.csv' })
    .getByRole('button', { name: '查看引用 notes.md:L3' })
    .press('Enter')
  await review.getByText('Casey will book the lab by 2026-11-30.', { exact: true }).waitFor()
  await review.screenshot({ path: screenshot })
  await page.getByText(/^执行记录（/).click()
  await page.getByText('读取片段：完成', { exact: true }).waitFor()
  assert.equal(await page.getByText('提交草稿：失败', { exact: true }).count(), 2)
}

try {
  await mkdir(workspace)
  await mkdir(resolve('dist/verification'), { recursive: true })
  await withWindow(submitWithoutConsent)
  await replayHistory()
  await withWindow(checkHistory)
} finally {
  await rm(directory, { recursive: true, force: true })
}
