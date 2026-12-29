import { test } from 'node:test'
import { createHostSession } from '../../src/core/agent/host-session.ts'
import { __JARVIS_TEST_PROVIDER__ } from './packaged-provider.ts'
import { checkTimelineEvents, scenarios } from './timeline-scenarios.ts'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createWorkspaceRepository } from '../../src/core/storage/workspace-repo.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'
import { createWorkspaceFixture } from './workspace-fixture.ts'

test('the host selects a fresh script for each template on consecutive starts', async (t) => {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const tasks = createTaskRepository(db)
  const session = createHostSession({ tasks, emit() {}, provider: __JARVIS_TEST_PROVIDER__ })
  for (const scenario of scenarios) {
    const fixture = createWorkspaceFixture(scenario.fixture)
    t.after(() => fixture.remove())
    const workspace = createWorkspaceRepository(db).save(fixture.path)
    const task = tasks.create(workspace.id, scenario.template, scenario.request)
    await session.handle({
      v: 1,
      type: 'start',
      taskId: task.id,
      template: task.template,
      request: task.request,
      workspace: fixture.path,
      apiKey: 'synthetic'
    })
    checkTimelineEvents(scenario, tasks.listEvents(task.id))
  }
})
