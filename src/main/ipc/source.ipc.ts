import type { BrowserWindow, IpcMain } from 'electron'
import { z } from 'zod'
import { agentEventPayloads } from '../../shared/agent-events.ts'
import { citationLabel, citationsIn, createEvidence } from '../../shared/evidence.ts'
import { sourceChannels } from '../../shared/ipc-channels.ts'
import type { SourcePreview } from '../../shared/ipc-contracts.ts'
import type { TaskEvent } from '../../shared/domain-types.ts'
import type { Citation } from '../../shared/citations.ts'
import { taskIdSchema } from '../../shared/task-input.ts'
import { fileKindFor } from '../../core/tools/contracts.ts'
import { extractDocument } from '../../core/indexer/extractors/index.ts'
import { readWorkspaceFile } from '../../core/indexer/read-file.ts'
import type { createTaskRepository } from '../../core/storage/task-repo.ts'
import { requireTrustedWindow } from '../security/ipc-guard.ts'

const request = z.strictObject({ taskId: taskIdSchema, label: z.string().min(1).max(4096) })
const missing: SourcePreview = { status: 'missing', rows: [] }

// A label can only select a citation already present in this task's saved draft.
// Never accept a filesystem path or arbitrary range from the renderer.
function recordedSource(events: TaskEvent[], label: string) {
  const evidence = createEvidence()
  for (const event of events) {
    if (event.type === 'tool_result') evidence.record(event.payload)
    if (event.type !== 'draft_proposed') continue
    const draft = agentEventPayloads.draft_proposed.safeParse(event.payload).data
    if (!draft) continue
    const refs = citationsIn(draft.report, ...draft.actions.map((action) => action.task))
    const ref = refs.find((item) => citationLabel(item) === label)
    const excerpt = ref && evidence.excerpt(ref)
    if (ref && excerpt) return { ref, evidence }
  }
  throw new Error('Unknown citation')
}

function preview(
  ref: Citation,
  evidence: ReturnType<typeof createEvidence>,
  parts: string[]
): SourcePreview {
  if (ref.end > parts.length) return missing
  const context = ref.kind === 'page' ? 0 : 3
  const start = Math.max(1, ref.start - context)
  let changed = false
  const rows = parts.slice(start - 1, ref.end + context).map((text, offset) => {
    const position = start + offset
    const selected = position >= ref.start && position <= ref.end
    if (selected && !evidence.matches(ref.path, position, text)) changed = true
    return { position, selected, text }
  })
  return { status: changed ? 'changed' : 'current', rows }
}

async function locate(
  root: string,
  ref: Citation,
  evidence: ReturnType<typeof createEvidence>
): Promise<SourcePreview> {
  const kind = fileKindFor(ref.path)
  if (!kind) return missing
  try {
    const bytes = await readWorkspaceFile(root, ref.path)
    const document = await extractDocument(kind, bytes)
    if ('reason' in document || document.kind !== ref.kind) return missing
    return preview(ref, evidence, document.parts)
  } catch {
    return missing
  }
}

export function registerSourceIpc(
  ipc: Pick<IpcMain, 'handle'>,
  getWindow: () => BrowserWindow | null,
  rendererUrl: string,
  tasks: ReturnType<typeof createTaskRepository>
) {
  ipc.handle(sourceChannels.locate, async (event, payload: unknown) => {
    requireTrustedWindow(getWindow(), event, rendererUrl)
    const data = request.safeParse(payload).data
    if (!data) throw new Error('Invalid source selection')
    const { ref, evidence } = recordedSource(tasks.listEvents(data.taskId), data.label)
    const result = await locate(tasks.indexForTask(data.taskId).root, ref, evidence)
    requireTrustedWindow(getWindow(), event, rendererUrl)
    return result
  })
}
