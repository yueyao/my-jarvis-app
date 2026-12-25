import type { ArtifactDraft } from '../../shared/agent-events.ts'
import { proposeDraftInput, proposeDraftOutput } from './contracts.ts'

/**
 * Records a draft for approval. It never writes to disk: delivery happens only
 * after the user approves, from the approval IPC handler (see core/delivery/writer).
 */
export function createProposeDraft(capture: (draft: ArtifactDraft) => void) {
  return function proposeDraft(request: unknown) {
    const draft = proposeDraftInput.parse(request)
    capture({
      report: draft.report,
      actions: draft.actions.map((action) => ({
        task: action.task,
        ...(action.owner === undefined ? {} : { owner: action.owner }),
        ...(action.due === undefined ? {} : { due: action.due })
      }))
    })
    return proposeDraftOutput.parse({
      accepted: true,
      reportCharacters: draft.report.length,
      actionCount: draft.actions.length
    })
  }
}
