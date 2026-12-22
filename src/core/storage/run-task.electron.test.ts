import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runTask } from '../agent/run-task.ts'
import { createMockProvider } from '../llm/mock-provider.ts'
import { openDatabase } from './db.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'
import { createEventSnapshot } from '../../../test/support/event-snapshot.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'

const testFile = import.meta.filename

function withDatabase(context: { after: (fn: () => void) => void }, workspace: string) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-run-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const db = openDatabase(join(directory, 'jarvis.sqlite'))
  context.after(() => {
    db.close()
  })
  const saved = createWorkspaceRepository(db).save(workspace)
  const tasks = createTaskRepository(db)
  const task = tasks.create(saved.id, 'weekly_report', 'Summarize the workspace.')
  return { db, tasks, taskId: task.id }
}

test('records a complete tool round trip as an ordered event stream', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
      { kind: 'tool_call', name: 'search_docs', args: { query: 'duplicate filenames' } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report:
            '# 本周进展\n离线导入处理了全部 48 条示例记录。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\nMira 将测试重名文件。[notes.md:L3]',
          actions: [{ task: '测试重名文件 [notes.md:L3]', owner: 'Mira', due: '2026-12-01' }]
        }
      }
    ]
  })

  const result = await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    template: 'weekly_report'
  })

  assert.equal(result.kind.kind, 'draft')
  assert.equal(tasks.get(taskId)?.status, 'AWAITING_APPROVAL')
  createEventSnapshot(testFile, 'tool-round-trip').compare(tasks.listEvents(taskId))
})

test('records a guard failure and moves the task to FAILED', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
      { kind: 'tool_call', name: 'list_files', args: {} }
    ],
    onExhausted: 'repeat-last'
  })

  const result = await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    template: 'weekly_report',
    limits: { maxSteps: 2 }
  })

  assert.equal(result.kind.kind, 'failed')
  assert.equal(tasks.get(taskId)?.status, 'FAILED')
  createEventSnapshot(testFile, 'max-steps').compare(tasks.listEvents(taskId))
})

test('returns template issues to the model and accepts its corrected draft', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: { report: 'Unstructured report', actions: [] }
      },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report:
            '# 本周进展\n已完成导入。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\n继续验证。[notes.md:L3]',
          actions: []
        }
      }
    ]
  })

  const result = await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    template: 'weekly_report'
  })

  assert.equal(result.kind.kind, 'draft')
  assert.equal(tasks.get(taskId)?.status, 'AWAITING_APPROVAL')
  const correction = provider.requests[2]?.messages.at(-1)
  assert.ok(correction)
  assert.match(correction.content, /missing_section|缺少章节/)
  assert.doesNotMatch(correction.content, /"accepted":true/)
  const results = tasks
    .listEvents(taskId)
    .filter(
      (event) =>
        event.type === 'tool_result' &&
        (event.payload as { name?: string }).name === 'propose_draft'
    )
  assert.equal(results.length, 2)
  const rejected = results[0]?.payload as { ok: boolean; error: { code: string } }
  const accepted = results[1]?.payload as { result: { accepted: boolean } }
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error.code, 'invalid_argument')
  assert.equal(accepted.result.accepted, true)
  createEventSnapshot(testFile, 'draft-correction').compare(tasks.listEvents(taskId))
})

test('reports each committed event sequence to the host', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'propose_draft', args: { report: 'Done', actions: [] } }]
  })
  const sequences: number[] = []

  await runTask({
    tasks,
    provider,
    workspace: fixture.path,
    taskId,
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.',
    onEventAppended: (sequence) => sequences.push(sequence)
  })

  // 1-2 are task_created and RUNNING; the runtime's own events start at 3.
  assert.deepEqual(sequences, [3, 4, 5, 6])
  assert.equal(tasks.listEvents(taskId).at(-1)?.sequence, 7)
})

test('fails the task and rethrows when an event cannot be recorded', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  })
  const broken = new Error('synthetic write failure')

  await assert.rejects(
    runTask({
      tasks,
      provider,
      workspace: fixture.path,
      taskId,
      systemPrompt: 'Draft a cited weekly report.',
      userMessage: 'Summarize Orchard.',
      // Throws inside the tool-call callback, which runs within the loop's try block.
      onEventAppended: (sequence) => {
        if (sequence === 4) throw broken
      }
    }),
    broken
  )

  assert.equal(tasks.get(taskId)?.status, 'FAILED')
  // No guard_triggered: a broken host is not reported as a run outcome.
  assert.deepEqual(
    tasks.listEvents(taskId).map((event) => event.type),
    ['task_created', 'task_status_changed', 'step_started', 'tool_called', 'task_status_changed']
  )
})

test('requires a valid plan before tools and records only the accepted plan', async (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const { tasks, taskId } = withDatabase(context, fixture.path)
  const plan = { steps: ['读取项目记录', '整理周报'] }
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'list_files', args: {} },
      { kind: 'tool_call', name: 'submit_plan', args: { steps: [] } },
      { kind: 'tool_call', name: 'submit_plan', args: plan },
      { kind: 'tool_call', name: 'submit_plan', args: plan },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report:
            '# 本周进展\n完成导入。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\n继续验证。[notes.md:L3]',
          actions: []
        }
      }
    ]
  })
  const result = await runTask({
    tasks,
    taskId,
    workspace: fixture.path,
    provider,
    template: 'weekly_report',
    systemPrompt: 'Draft a cited weekly report.',
    userMessage: 'Summarize Orchard.'
  })
  const stream = tasks.listEvents(taskId)
  assert.deepEqual(
    stream.filter((event) => event.type === 'plan_created').map((event) => event.payload),
    [plan]
  )
  assert.deepEqual(
    stream
      .filter((event) => event.type === 'tool_result')
      .map((event) => (event.payload as { ok: boolean }).ok),
    [false, false, true, false, true, true]
  )
  assert.equal(result.kind.kind, 'draft')
  createEventSnapshot(testFile, 'plan-validation').compare(stream)
})

test('marks a task failed when the final draft event cannot be committed', async (context) => {
  const { tasks, taskId, db } = withDatabase(context, '/synthetic/workspace')
  db.exec(`CREATE TRIGGER reject_draft BEFORE INSERT ON task_events
    WHEN NEW.type = 'draft_proposed' BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;`)
  const provider = createMockProvider({
    steps: [{ kind: 'tool_call', name: 'propose_draft', args: { report: 'Done', actions: [] } }]
  })
  await assert.rejects(
    runTask({
      tasks,
      taskId,
      provider,
      workspace: '/synthetic/workspace',
      systemPrompt: 'Draft.',
      userMessage: 'Summarize.'
    }),
    /synthetic failure/
  )
  assert.equal(tasks.get(taskId)?.status, 'FAILED')
  createEventSnapshot(testFile, 'draft-write-failure').compare(tasks.listEvents(taskId))
})

test('rejects unseen meeting citations until the model reads the missing evidence', async (context) => {
  const fixture = createWorkspaceFixture('09-sundial-meeting')
  context.after(() => fixture.remove())
  const db = openDatabase(':memory:')
  context.after(() => db.close())
  const workspace = createWorkspaceRepository(db).save(fixture.path)
  const tasks = createTaskRepository(db)
  const task = tasks.create(workspace.id, 'meeting_followup', '整理 Sundial 会议跟进')
  const draft = {
    report:
      '# 决议\n批准两天测试。[notes.md:L2]\n# 行动项\n预订实验室。[notes.md:L3]\n# 待确认\n传感器采购仍待确认。[notes.md:L4]',
    actions: [{ task: '预订实验室 [notes.md:L3]', owner: 'Casey', due: '2026-11-30' }]
  }
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['核对会议纪要', '整理行动项'] } },
      { kind: 'tool_call', name: 'search_docs', args: { query: 'approved' } },
      { kind: 'tool_call', name: 'propose_draft', args: draft },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 3, end: 4 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: { ...draft, actions: [{ task: '预订实验室 [notes.md:L3] [notes.md:L99]' }] }
      },
      { kind: 'tool_call', name: 'propose_draft', args: draft }
    ]
  })
  const result = await runTask({
    tasks,
    taskId: task.id,
    workspace: fixture.path,
    provider,
    template: task.template,
    systemPrompt: 'Prepare meeting minutes.',
    userMessage: task.request
  })
  assert.equal(result.kind.kind, 'draft')
  const first = provider.requests[3]?.messages.at(-1)?.content ?? ''
  assert.match(first, /notes\.md:L3/)
  assert.match(first, /notes\.md:L4/)
  assert.doesNotMatch(first, /notes\.md:L2/)
  assert.match(provider.requests[5]?.messages.at(-1)?.content ?? '', /notes\.md:L99/)
  const stream = tasks.listEvents(task.id)
  assert.equal(stream.filter((event) => event.type === 'draft_proposed').length, 1)
  assert.equal(tasks.get(task.id)?.status, 'AWAITING_APPROVAL')
  createEventSnapshot(testFile, 'meeting-evidence').compare(stream)
})
