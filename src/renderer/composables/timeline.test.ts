import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Task, TaskEvent } from '../../shared/domain-types.ts'
import { citationsIn } from '../../shared/evidence.ts'
import { projectTimeline } from './timeline.ts'

const task: Task = {
  id: 'task-1',
  workspaceId: 'ws-1',
  status: 'AWAITING_APPROVAL',
  template: 'weekly_report',
  request: 'Summarize Orchard.',
  createdAt: '2026-12-07T00:00:00.000Z'
}

let sequence = 0
function event(type: string, payload: unknown): TaskEvent {
  sequence += 1
  return { taskId: task.id, sequence, type, payload, createdAt: '2026-12-07T00:00:00.000Z' }
}

test('projects a run into ordered timeline entries with tool summaries', () => {
  sequence = 0
  const events = [
    event('task_created', { status: 'PENDING', template: 'weekly_report', request: 'Summarize.' }),
    event('task_status_changed', { previousStatus: 'PENDING', status: 'RUNNING' }),
    event('step_started', { step: 1 }),
    event('tool_called', { step: 1, callId: 'c1', name: 'search_docs', args: { query: 'export' } }),
    event('tool_result', {
      step: 1,
      callId: 'c1',
      name: 'search_docs',
      ok: true,
      result: { matches: [] }
    }),
    event('tool_result', {
      step: 1,
      callId: 'c2',
      name: 'read_chunk',
      ok: false,
      error: { code: 'invalid_argument', message: 'bad range' }
    }),
    event('draft_proposed', {
      step: 2,
      report: '# 本周进展\n完成。[notes.md:L2]',
      actions: [{ task: 'x' }]
    }),
    event('task_status_changed', { previousStatus: 'RUNNING', status: 'AWAITING_APPROVAL' })
  ]

  const view = projectTimeline(task, events)
  assert.equal(view.templateLabel, '项目周报')
  assert.equal(view.lastSequence, 8)
  assert.deepEqual(
    view.entries.map((entry) => [entry.key, entry.kind, entry.title]),
    [
      ['1', 'status', '创建任务（项目周报）'],
      ['2', 'status', '运行中'],
      ['3', 'step', '第 1 步'],
      ['4', 'tool', '检索文档'],
      ['5', 'tool', '检索文档：完成'],
      ['6', 'tool', '读取片段：失败'],
      ['7', 'draft', '草稿已提交'],
      ['8', 'status', '待审批']
    ]
  )
  assert.equal(view.entries[3]?.detail, '{"query":"export"}')
  assert.equal(view.entries[5]?.detail, 'invalid_argument bad range')
  assert.equal(view.entries[5]?.ok, false)
  assert.deepEqual(view.draft, { report: '# 本周进展\n完成。[notes.md:L2]', actions: 1 })
  assert.deepEqual(view.citations, [{ path: 'notes.md', kind: 'line', start: 2, end: 2 }])
})

test('skips unknown event types so newer events do not break older builds', () => {
  sequence = 0
  const view = projectTimeline(task, [
    event('future_event', { anything: true }),
    event('step_started', { step: 1 })
  ])
  assert.deepEqual(
    view.entries.map((entry) => entry.title),
    ['第 1 步']
  )
  assert.equal(view.lastSequence, 2)
})

test('shortens long tool results but keeps the full payload in the events', () => {
  sequence = 0
  const long = { text: 'x'.repeat(500) }
  const view = projectTimeline(task, [
    event('tool_result', { step: 1, callId: 'c1', name: 'read_chunk', ok: true, result: long })
  ])
  const detail = view.entries[0]?.detail ?? ''
  assert.ok(detail.length <= 161)
  assert.ok(detail.endsWith('…'))
})

test('parses single-line and range citations from the draft', () => {
  assert.deepEqual(citationsIn('A [a.md:L2] B [b.txt:L3-L5] C [c.md:L7-9] D [d.pdf:P1]'), [
    { path: 'a.md', kind: 'line', start: 2, end: 2 },
    { path: 'b.txt', kind: 'line', start: 3, end: 5 },
    { path: 'c.md', kind: 'line', start: 7, end: 9 },
    { path: 'd.pdf', kind: 'page', start: 1, end: 1 }
  ])
})

test('rebuilds the same timeline from the persisted week-3 snapshot', () => {
  // The snapshot is what task_events held after a real run, so a restart that reads
  // the same events must render the same timeline.
  const events = JSON.parse(
    readFileSync(
      new URL(
        '../../core/storage/run-task.electron.test.tool-round-trip.events.json',
        import.meta.url
      ),
      'utf8'
    )
  ) as TaskEvent[]
  const first = projectTimeline(task, events)
  const second = projectTimeline(task, structuredClone(events))
  assert.deepEqual(first, second)
  assert.deepEqual(
    first.entries.filter((entry) => entry.kind === 'tool').map((entry) => entry.title),
    [
      '提交计划',
      '提交计划：完成',
      '检索文档',
      '检索文档：完成',
      '读取片段',
      '读取片段：完成',
      '提交草稿',
      '提交草稿：完成'
    ]
  )
  assert.equal(first.draft?.actions, 1)
  assert.deepEqual(first.plan, ['查找项目进展', '整理周报'])
})

test('deduplicates citations without merging different ranges or position kinds', () => {
  assert.deepEqual(citationsIn('[a:L2] [a:L2] [a:L2-4] [a:P2-P4]'), [
    { path: 'a', kind: 'line', start: 2, end: 2 },
    { path: 'a', kind: 'line', start: 2, end: 4 },
    { path: 'a', kind: 'page', start: 2, end: 4 }
  ])
  assert.deepEqual(citationsIn('[a:L0] [a:L5-2] [a:L1-P2] [a:P999999999999999999999]'), [])
})

test('projects the public plan separately from turn status, including a failed last turn', () => {
  const stream = [
    event('step_started', { step: 1 }),
    event('plan_created', { steps: ['查找记录', '生成周报'] }),
    event('step_started', { step: 2 }),
    event('guard_triggered', { guard: 'provider_error', step: 2, detail: 'timeout' }),
    event('task_status_changed', { previousStatus: 'RUNNING', status: 'FAILED' })
  ]
  const view = projectTimeline({ ...task, status: 'FAILED' }, stream)
  assert.deepEqual(view.plan, ['查找记录', '生成周报'])
  assert.deepEqual(
    view.entries.filter((entry) => entry.kind === 'step').map((entry) => entry.detail),
    ['已结束', '失败']
  )
  assert.deepEqual(projectTimeline(task, []).plan, [])
})

test('replays report and action evidence as it was before the draft, without later reads', () => {
  const read = (text: string) =>
    event('tool_result', {
      ok: true,
      name: 'read_chunk',
      result: {
        supported: true,
        path: 'notes.md',
        start: 2,
        end: 3,
        text,
        truncated: false
      }
    })
  const stream = [
    read('原始决议\n原始行动'),
    event('draft_proposed', {
      report: '已批准 [notes.md:L2]',
      actions: [
        { task: '预订 [notes.md:L3]', owner: 'Casey', due: '2026-11-30' },
        { task: '跟进 [notes.md:L4]' }
      ]
    }),
    read('后续决议\n后续行动')
  ]
  const view = projectTimeline(task, stream)
  assert.deepEqual(view.sources, [
    { label: 'notes.md:L2', excerpt: '原始决议' },
    { label: 'notes.md:L3', excerpt: '原始行动' },
    { label: 'notes.md:L4', excerpt: null }
  ])
  assert.equal(view.actionItems[0]?.owner, 'Casey')
  assert.equal(view.actionItems[0]?.due, '2026-11-30')
  assert.deepEqual(projectTimeline(task, structuredClone(stream)), view)
})
