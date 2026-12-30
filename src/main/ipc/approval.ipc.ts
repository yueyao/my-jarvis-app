import type Database from 'better-sqlite3'
import type { BrowserWindow, IpcMain } from 'electron'
import { createApprovalService, PublishedDraftError } from '../../core/delivery/approval.ts'
import { approvalRequest } from '../../shared/delivery.ts'
import { approvalChannels } from '../../shared/ipc-channels.ts'
import { requireTrustedWindow } from '../security/ipc-guard.ts'

// Filesystem and database exceptions may include private paths. Only stable
// error messages may cross the IPC boundary or appear in Electron diagnostics.
function publicError(error: unknown) {
  return new Error(
    error instanceof PublishedDraftError ? 'Draft already published' : 'Unable to decide draft'
  )
}

export function registerApprovalIpc(
  ipc: Pick<IpcMain, 'handle'>,
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  db: Database.Database,
  notifyTaskChanged: (taskId: string) => void
) {
  const decide = createApprovalService(db)
  ipc.handle(approvalChannels.decide, (event, payload: unknown) => {
    requireTrustedWindow(getWindow(), event, rendererUrl)
    const request = approvalRequest.safeParse(payload).data
    if (!request) throw new Error('Invalid draft decision')
    let outcome
    try {
      outcome = decide(request)
    } catch (error) {
      throw publicError(error)
    }
    if (outcome.changed) notifyTaskChanged(request.taskId)
    return outcome.result
  })
}
