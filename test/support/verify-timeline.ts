// T9 runs only against the isolated test app. Never seed or rewrite its database.
import './network-guard.ts'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core'
import { checkTimelineEvents, scenarios, type Scenario } from './timeline-scenarios.ts'
import { checkActionRow, checkDecision } from './verify-delivery.ts'
import { createWorkspaceFixture } from './workspace-fixture.ts'

const mac = process.arch === 'x64' ? 'mac' : `mac-${process.arch}`
const executablePath = resolve('dist/test', mac, 'My Jarvis Test.app/Contents/MacOS/My Jarvis Test')
const evidence = resolve('dist/verification')
const record = process.argv.includes('--record')

async function submit(app: ElectronApplication, page: Page, workspace: string, scenario: Scenario) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, workspace)
  await page.getByRole('button', { name: '选择目录' }).click()
  await page.getByRole('button', { name: '授权发送' }).click()
  if (record) await pause(1600)
  await page.getByRole('button', { name: '同意并授权' }).click()
  await page.getByRole('button', { name: '撤销' }).waitFor()
  await page.getByLabel('API Key', { exact: true }).fill('synthetic-demo')
  await page.getByRole('button', { name: '保存' }).click()
  await page.getByText('已配置，末 4 位 demo。').waitFor()
  await page.getByRole('combobox', { name: '模板' }).selectOption(scenario.template)
  await page.getByLabel('任务描述').fill(scenario.request)
  if (record) await pause(1400)
  await page.getByRole('button', { name: '提交任务' }).click()
}

async function verifyTimeline(page: Page, scenario: Scenario, reopen: boolean) {
  const timeline = page.getByRole('region', { name: '任务时间线' })
  await timeline
    .locator('strong')
    .filter({ hasText: /^待审批$/ })
    .waitFor()
  await timeline.getByRole('region', { name: '任务计划' }).getByText(scenario.plan).waitFor()
  const review = timeline.getByRole('region', { name: '草稿与引用' })
  await checkActionRow(page, scenario)
  if (record) {
    await timeline.evaluate((element) => element.scrollIntoView())
    await pause(1800)
  }
  const label = scenario.snapshot === 'pdf' ? 'brief.pdf:P2' : 'notes.md:L2'
  await review
    .getByRole('button', { name: '查看引用 ' + label })
    .first()
    .click()
  const drawer = page.getByRole('complementary', { name: '当前原文' })
  await drawer.getByText(label, { exact: true }).waitFor()
  if (reopen) {
    await drawer.getByText('原文已更改').waitFor()
    await drawer.locator('mark').getByText('Revised source.', { exact: true }).waitFor()
  } else {
    await drawer.locator('mark').getByText(scenario.quote, { exact: true }).waitFor()
    await page.screenshot({ path: join(evidence, scenario.fixture + '-source.png') })
  }
  await drawer.getByRole('button', { name: '关闭原文' }).click()
  await review.getByText(scenario.quote, { exact: true }).waitFor()
  if (record) await pause(1400)
  await timeline.getByText(/^执行记录（/).click()
  for (const title of ['提交计划', '检索文档', '读取片段', '提交草稿']) {
    await timeline.getByText(title + '：完成', { exact: true }).waitFor()
  }
  assert.equal(
    await timeline.getByText('提交草稿：失败', { exact: true }).count(),
    scenario.corrections
  )
  if (record) {
    await timeline.getByText('读取片段：完成', { exact: true }).scrollIntoViewIfNeeded()
    await pause(1800)
  }
  const events = await page.evaluate(async () => {
    const [workspace] = await window.jarvisApi.listWorkspaces()
    if (!workspace) throw new Error('Missing saved workspace')
    const tasks = await window.jarvisApi.listTasks(workspace.id)
    if (tasks.length !== 1 || !tasks[0]) throw new Error('Expected one saved task')
    return window.jarvisApi.listTaskEvents(tasks[0].id)
  })
  checkTimelineEvents(scenario, events)
  return { events, text: await timeline.innerText() }
}

async function run(scenario: Scenario) {
  const profile = await mkdtemp(join(tmpdir(), 'jarvis-timeline-'))
  const fixture = createWorkspaceFixture(scenario.fixture)
  async function inspect(reopen: boolean) {
    const stage = reopen ? 'reopened' : 'submitted'
    const app = await electron.launch({
      executablePath,
      args: [
        `--user-data-dir=${profile}`,
        '--use-mock-keychain',
        '--disable-background-networking'
      ],
      ...(record
        ? { recordVideo: { dir: evidence, size: { width: 900, height: 620 } }, slowMo: 300 }
        : {})
    })
    try {
      const page = await app.firstWindow({ timeout: 30000 })
      page.setDefaultTimeout(15000)
      await page.getByRole('heading', { name: '工作区' }).waitFor()
      if (!reopen) await submit(app, page, fixture.path, scenario)
      const result = await verifyTimeline(page, scenario, reopen)
      if (!record)
        await page.getByRole('region', { name: '任务时间线' }).screenshot({
          path: join(evidence, `${scenario.fixture}-${stage}.png`)
        })
      if (reopen) await checkDecision(page, result.events, fixture.path, scenario, evidence)
      return result
    } catch (error) {
      await app
        .windows()[0]
        ?.screenshot({ path: join(evidence, 'timeline-failure.png'), timeout: 3000 })
        .catch(() => {})
      throw error
    } finally {
      const video = app.windows()[0]?.video()
      await app.close()
      if (video) {
        await video.saveAs(join(evidence, `${scenario.fixture}-${stage}.webm`))
        await video.delete()
      }
    }
  }

  try {
    const original = await inspect(false)
    if (scenario.snapshot === 'pdf') {
      const path = join(fixture.path, 'brief.pdf')
      const originalPDF = await readFile(path, 'latin1')
      // Preserve stream lengths and cross-reference offsets in the synthetic PDF.
      const [first, second] = scenario.quote.split(' Dara ')
      assert.ok(first && second)
      const revised = originalPDF
        .replace(first, 'Revised source.'.padEnd(first.length))
        .replace('Dara ' + second, ' '.repeat(second.length + 5))
      assert.equal(revised.length, originalPDF.length)
      await writeFile(path, revised, 'latin1')
    } else {
      await writeFile(join(fixture.path, 'notes.md'), 'Updated\nRevised source.\n')
    }
    assert.deepEqual(await inspect(true), original)
    console.log(
      `${scenario.fixture}: ${original.events.length} events and the timeline survived restart.`
    )
  } finally {
    fixture.remove()
    await rm(profile, { recursive: true, force: true })
  }
}

await mkdir(evidence, { recursive: true })
for (const scenario of scenarios) await run(scenario)
