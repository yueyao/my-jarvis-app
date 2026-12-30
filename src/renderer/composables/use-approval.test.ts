import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { ApprovalRequest, ApprovalResult } from '../../shared/delivery.ts'
import type { Task, TaskEvent } from '../../shared/domain-types.ts'
import { projectTimeline } from './timeline.ts'
import { useApproval } from './use-approval.ts'

const task: Task = {
  id: '<id-1>',
  workspaceId: 'ws',
  status: 'AWAITING_APPROVAL',
  template: 'weekly_report',
  request: 'report',
  createdAt: '<time>'
}
const request: ApprovalRequest = { taskId: task.id, draftSequence: 16, decision: 'approve' }

test('restores a pending review and both terminal decisions from the recorded stream', () => {
  for (const kind of ['approved', 'rejected']) {
    const events = JSON.parse(
      readFileSync('src/main/ipc/approval.ipc.electron.test.' + kind + '.events.json', 'utf8')
    ) as TaskEvent[]
    const pending = projectTimeline(task, events.slice(0, 17))
    assert.equal(pending.draftSequence, 16)
    assert.equal(pending.taskStatus, 'AWAITING_APPROVAL')
    const result = projectTimeline(
      { ...task, status: kind === 'approved' ? 'COMPLETED' : 'REJECTED' },
      events
    )
    assert.equal(result.entries.at(-2)?.title, kind === 'approved' ? '已批准写入' : '已拒绝写入')
    assert.equal(result.entries.at(-2)?.detail, kind === 'approved' ? 'Jarvis-Output/<id-1>' : '')
    assert.equal(result.draft?.report, pending.draft?.report)
    assert.equal(result.taskStatus, kind === 'approved' ? 'COMPLETED' : 'REJECTED')
  }
})

test('a second click cannot submit a competing decision during or after publication', async () => {
  const calls: ApprovalRequest[] = []
  let complete: (result: ApprovalResult) => void = () => {}
  const state = useApproval((input) => {
    calls.push(input)
    return new Promise((resolve) => {
      complete = resolve
    })
  })
  const first = state.decide(request)
  assert.equal(state.busy.value, true)
  await state.decide({ ...request, decision: 'reject' })
  complete({ status: 'COMPLETED', directory: 'Jarvis-Output/<id-1>' })
  await first
  await state.decide(request)
  assert.deepEqual(calls, [request])
  assert.equal(state.receipt.value?.status, 'COMPLETED')
  assert.equal(state.busy.value, false)
})

test('keeps errors generic and waits for another explicit click after a failed decision', async () => {
  let calls = 0
  const state = useApproval(() => {
    if (++calls === 1) return Promise.reject(new Error('/synthetic/path'))
    return Promise.resolve({ status: 'REJECTED' })
  })
  await state.decide(request)
  assert.match(state.error.value, /失败/)
  assert.doesNotMatch(state.error.value, /synthetic/)
  assert.equal(state.busy.value, false)
  assert.equal(calls, 1)
  await state.decide({ ...request, decision: 'reject' })
  assert.equal(state.error.value, '')
  assert.equal(state.receipt.value?.status, 'REJECTED')
})

test('tells the user to reconcile an existing delivery instead of reporting a rejection', async () => {
  const state = useApproval(() => Promise.reject(new Error('IPC: Draft already published')))
  await state.decide({ ...request, decision: 'reject' })
  assert.match(state.error.value, /已存在/)
  assert.equal(state.receipt.value, null)
})
