import assert from 'node:assert/strict'
import { writeFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createEventSnapshot } from '../../../test/support/event-snapshot.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'
import { pdfScript } from '../../../test/support/pdf-scenario.ts'
import { createMockProvider } from '../llm/mock-provider.ts'
import { createHostSession } from '../agent/host-session.ts'
import { openDatabase } from './db.ts'
import { createIndexRepository } from './index-repo.ts'
import { createTaskRepository } from './task-repo.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'

function setup(t: TestContext, fixture: string) {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const copy = createWorkspaceFixture(fixture)
  t.after(() => copy.remove())
  const workspace = createWorkspaceRepository(db).save(copy.path)
  const tasks = createTaskRepository(db)
  const task = tasks.create(workspace.id, 'weekly_report', '整理 Fen 周报')
  const index = createIndexRepository(db, workspace.id)
  const request = {
    v: 1,
    type: 'start',
    workspace: copy.path,
    apiKey: 'synthetic',
    template: task.template,
    taskId: task.id,
    request: task.request
  } as const
  return { tasks, task, index, request }
}

test('host runs the weekly template with indexed PDF pages and stores replayable evidence', async (t) => {
  const { tasks, task, index, request } = setup(t, '08-fen-weekly')
  const provider = createMockProvider(pdfScript)
  const host = createHostSession({ tasks, provider: () => provider, emit: () => undefined })
  await host.handle(request)
  assert.equal(tasks.get(task.id)?.status, 'AWAITING_APPROVAL')
  assert.match(provider.requests[0]?.messages[0]?.content ?? '', /PDF page/)
  assert.doesNotMatch(
    provider.requests[0]?.messages[0]?.content ?? '',
    /PDF tools return supported=false/
  )
  assert.equal(index.search('Dara', 1).matches[0]?.line, 2)
  createEventSnapshot(import.meta.filename, 'pdf').compare(tasks.listEvents(task.id))
})

test('host rejects mismatched workspace before indexing or requesting model output', async (t) => {
  const { tasks, task, request } = setup(t, '08-fen-weekly')
  const provider = createMockProvider(pdfScript)
  const host = createHostSession({ tasks, provider: () => provider, emit: () => undefined })
  await host.handle({ ...request, workspace: '/synthetic/other' })
  assert.equal(provider.requests.length, 0)
  assert.equal(tasks.get(task.id)?.status, 'FAILED')
})

test('a changed file must be read again before submitting the draft', async (t) => {
  const { tasks, task, request } = setup(t, '01-orchard-weekly')
  const draft = {
    report: '# 本周进展\n见原文。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\n暂无',
    actions: []
  }
  const read = {
    kind: 'tool_call',
    name: 'read_chunk',
    args: { path: 'notes.md', start: 2, end: 2 }
  } as const
  const propose = { kind: 'tool_call', name: 'propose_draft', args: draft } as const
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['读取进展'] } },
      read,
      propose,
      read,
      propose
    ]
  })
  const host = createHostSession({
    tasks,
    provider: () => provider,
    emit: (event) => {
      if (event.type === 'event' && event.sequence === 9)
        writeFileSync(join(request.workspace, 'notes.md'), 'Updated\nChanged.')
    }
  })
  await host.handle(request)
  assert.match(provider.requests[3]?.messages.at(-1)?.content ?? '', /已改变/)
  assert.equal(tasks.get(task.id)?.status, 'AWAITING_APPROVAL')
  createEventSnapshot(import.meta.filename, 'changed').compare(tasks.listEvents(task.id))
})

test('preserves a long line match after width normalization and refuses traversal or links', async (t) => {
  const { tasks, task, request } = setup(t, '01-orchard-weekly')
  writeFileSync(join(request.workspace, 'notes.md'), 'x'.repeat(800) + ' ＭＩＲＡ')
  const other = createWorkspaceFixture('09-sundial-meeting')
  t.after(() => other.remove())
  symlinkSync(join(other.path, 'notes.md'), join(request.workspace, 'outside.txt'))
  const provider = createMockProvider({
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['检查检索结果'] } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: '../notes.md', start: 1, end: 1 } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'outside.txt', start: 1, end: 1 } },
      { kind: 'tool_call', name: 'search_docs', args: { query: 'Mira' } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report: '# 本周进展\n匹配 [notes.md:L1]\n# 风险与待决\n暂无\n# 下一步\n暂无',
          actions: []
        }
      }
    ]
  })
  await createHostSession({ tasks, provider: () => provider, emit: () => undefined }).handle(
    request
  )
  for (const step of [2, 3])
    assert.match(provider.requests[step]?.messages.at(-1)?.content ?? '', /invalid_argument/)
  assert.match(provider.requests[4]?.messages.at(-1)?.content ?? '', /ＭＩＲＡ/)
  assert.equal(tasks.get(task.id)?.status, 'AWAITING_APPROVAL')
  createEventSnapshot(import.meta.filename, 'normalized').compare(tasks.listEvents(task.id))
})
