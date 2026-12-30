import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { agentEventPayloads } from '../../src/shared/agent-events.ts'
import type { TaskEvent } from '../../src/shared/domain-types.ts'
import type { Scenario } from './timeline-scenarios.ts'

export async function checkActionRow(page: Page, scenario: Scenario) {
  const row = page.getByRole('table', { name: '行动清单.csv' }).locator('tbody tr').first()
  const [owner, due] = scenario.action.split(' · ')
  assert.ok(owner && due)
  await row.getByText(owner, { exact: true }).waitFor()
  await row.getByText(due, { exact: true }).waitFor()
}

export async function checkDecision(
  page: Page,
  events: TaskEvent[],
  workspace: string,
  scenario: Scenario,
  evidence: string
) {
  const proposal = events.find((event) => event.type === 'draft_proposed')
  assert.ok(proposal)
  const { taskId, sequence: draftSequence } = proposal
  const { report, actions } = agentEventPayloads.draft_proposed.parse(proposal.payload)
  const review = page.getByRole('region', { name: '草稿与引用' })
  await review.getByRole('button', { name: '源码' }).click()
  assert.equal(await review.locator('pre').textContent(), report)
  await review.getByRole('button', { name: '预览' }).click()
  assert.equal(await review.locator('pre').count(), 0)
  const before = await readdir(workspace)
  assert.equal(before.includes('Jarvis-Output'), false)
  const reject = scenario.snapshot === 'meeting-evidence'
  const button = review.getByRole('button', { name: reject ? '拒绝写入' : '批准写入' })
  await button.scrollIntoViewIfNeeded()
  await review.screenshot({ path: join(evidence, scenario.fixture + '-review.png') })
  if (scenario.snapshot === 'pdf') await button.dblclick()
  else await button.click()
  const timeline = page.getByRole('region', { name: '任务时间线' })
  await timeline
    .locator('strong')
    .filter({ hasText: reject ? /^已拒绝$/ : /^已完成$/ })
    .waitFor()
  await review
    .getByRole('status')
    .getByText(reject ? /未写入文件/ : /已保存/)
    .first()
    .waitFor()
  await review.screenshot({ path: join(evidence, scenario.fixture + '-result.png') })
  if (reject) {
    assert.deepEqual(await readdir(workspace), before)
  } else {
    const directory = 'Jarvis-Output/' + taskId
    const target = join(workspace, directory)
    const reportFile = join(target, '报告.md')
    const original = await stat(reportFile, { bigint: true })
    const repeated = await page.evaluate(
      ({ taskId, draftSequence }) =>
        Promise.all(
          [1, 2].map(() =>
            window.jarvisApi.decideDraft({ taskId, draftSequence, decision: 'approve' })
          )
        ),
      { taskId, draftSequence }
    )
    assert.deepEqual(repeated, Array(2).fill({ status: 'COMPLETED', directory }))
    assert.equal((await stat(reportFile, { bigint: true })).mtimeNs, original.mtimeNs)
    assert.deepEqual(await readdir(join(workspace, 'Jarvis-Output')), [taskId])
    assert.deepEqual((await readdir(target)).sort(), ['报告.md', '行动清单.csv'])
    assert.equal(await readFile(reportFile, 'utf8'), report)
    const csv = await readFile(join(target, '行动清单.csv'), 'utf8')
    assert.equal(
      csv,
      '\uFEFF行动项,负责人,截止日期\r\n' +
        actions.map((a) => '"' + a.task + '","' + a.owner + '","' + a.due + '"\r\n').join('')
    )
  }
  const saved = await page.evaluate((id) => window.jarvisApi.listTaskEvents(id), taskId)
  assert.deepEqual(saved.slice(0, events.length), events)
  assert.deepEqual(
    saved.slice(events.length).map((e) => e.type),
    ['approval_decided', 'task_status_changed']
  )
  console.log(
    scenario.fixture,
    reject
      ? 'rejected without workspace changes'
      : 'approved once, repeated twice with identical receipt'
  )
}
