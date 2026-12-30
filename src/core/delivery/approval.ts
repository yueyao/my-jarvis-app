import type Database from 'better-sqlite3'
import { agentEventPayloads } from '../../shared/agent-events.ts'
import {
  deliveryDirectory,
  type ApprovalRequest,
  type ApprovalResult
} from '../../shared/delivery.ts'
import { createTaskRepository } from '../storage/task-repo.ts'
import { proposeDraftInput } from '../tools/contracts.ts'
import { alreadyPublished, publishDraft } from './writer.ts'

export class PublishedDraftError extends Error {}

function deliver(
  workspace: string,
  taskId: string,
  decision: ApprovalRequest['decision'],
  payload: unknown
) {
  const draft = proposeDraftInput.parse(agentEventPayloads.draft_proposed.parse(payload))
  if (decision === 'approve') publishDraft(workspace, taskId, draft)
  else if (alreadyPublished(workspace, taskId, draft)) throw new PublishedDraftError()
}

// Called only by the main process. The immediate transaction serializes decisions
// across connections. Stage the audit rows first so an event failure cannot publish.
export function createApprovalService(db: Database.Database) {
  const tasks = createTaskRepository(db)
  const workspace = db.prepare<[string], { path: string }>(
    'SELECT path FROM workspaces WHERE id = ?'
  )
  const decide = db.transaction(({ taskId, draftSequence, decision }: ApprovalRequest) => {
    const task = tasks.get(taskId)
    if (!task) throw new Error('Unknown task')
    const events = tasks.listEvents(taskId)
    const proposal = events.filter((event) => event.type === 'draft_proposed').at(-1)
    if (!proposal || proposal.sequence !== draftSequence) throw new Error('Unknown draft')
    const result: ApprovalResult =
      decision === 'approve'
        ? { status: 'COMPLETED', directory: deliveryDirectory(taskId) }
        : { status: 'REJECTED' }
    if (
      task.status === result.status &&
      events.some((event) => event.type === 'approval_decided')
    ) {
      return { result, changed: false }
    }
    if (task.status !== 'AWAITING_APPROVAL') throw new Error('Task cannot be decided')
    const saved = workspace.get(task.workspaceId)
    if (!saved) throw new Error('Unknown workspace')
    tasks.appendEvent(taskId, 'approval_decided', { draftSequence, decision, ...result })
    tasks.transition(taskId, result.status)
    deliver(saved.path, taskId, decision, proposal.payload)
    return { result, changed: true }
  })
  return (request: ApprovalRequest) => decide.immediate(request)
}
