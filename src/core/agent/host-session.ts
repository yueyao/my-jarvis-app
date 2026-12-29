import type { HostErrorCode, HostMessage, HostRequest } from '../../shared/host-protocol.ts'
import { hostProtocolVersion } from '../../shared/host-protocol.ts'
import type { TemplateId } from '../../shared/agent-templates.ts'
import type { Provider } from '../llm/provider.ts'
import type { createTaskRepository } from '../storage/task-repo.ts'
import { runTask } from './run-task.ts'
import { systemPromptFor } from './templates.ts'
import type { RunKind } from './runtime.ts'

export const defaultToolGuide = `Tools:
- submit_plan records your intended actions. Submit it before calling other tools.
- list_files lists Markdown, text and PDF files.
- search_docs finds a literal phrase. The line field is the line number for text or the page number for PDFs.
- read_chunk reads inclusive, one-based line or PDF page ranges. Each returned line represents one position.
- propose_draft submits the finished report and action list for approval. It writes nothing.

Rules:
- Never state a fact that you did not read through a tool.
- Give each action item the owner and due date exactly as written in the source, when present.
- Cite PDF pages as [brief.pdf:P2]. If a PDF lacks a text layer, say so and do not guess.
- Call propose_draft when you have enough evidence. A draft that breaks the template is
  returned to you with the list of issues; fix them and call it again.`

export interface HostSessionOptions {
  tasks: ReturnType<typeof createTaskRepository>
  emit(message: HostMessage): void
  /** Builds the model provider for a run; tests inject the scripted one. */
  provider: (apiKey: string, template: TemplateId, request: string) => Provider
  toolGuide?: string
}

export type HostSession = ReturnType<typeof createHostSession>

function outcomeOf(kind: RunKind): 'awaiting_approval' | 'failed' | 'cancelled' {
  if (kind.kind === 'draft') return 'awaiting_approval'
  return kind.kind
}

/**
 * The Agent host's request handler: one task at a time, run by the core runtime
 * against the shared database. Each committed event sequence is reported so main
 * can refresh the timeline without polling.
 */
export function createHostSession(options: HostSessionOptions) {
  let active: { taskId: string; controller: AbortController } | null = null

  function fail(code: HostErrorCode, taskId?: string): void {
    options.emit(
      taskId === undefined
        ? { v: hostProtocolVersion, type: 'error', code }
        : { v: hostProtocolVersion, type: 'error', code, taskId }
    )
  }

  async function start(request: Extract<HostRequest, { type: 'start' }>): Promise<void> {
    if (active) {
      fail('busy', request.taskId)
      return
    }
    const run = { taskId: request.taskId, controller: new AbortController() }
    active = run
    try {
      const result = await runTask({
        tasks: options.tasks,
        provider: options.provider(request.apiKey, request.template, request.request),
        workspace: request.workspace,
        taskId: request.taskId,
        systemPrompt: systemPromptFor(request.template, options.toolGuide ?? defaultToolGuide),
        userMessage: request.request,
        template: request.template,
        signal: run.controller.signal,
        onEventAppended: (sequence) =>
          options.emit({ v: hostProtocolVersion, type: 'event', taskId: request.taskId, sequence })
      })
      options.emit({
        v: hostProtocolVersion,
        type: 'finished',
        taskId: request.taskId,
        outcome: outcomeOf(result.kind)
      })
    } catch {
      // runTask already tried to mark the task FAILED. A throw here means the host is
      // unhealthy; main decides whether to restart it.
      fail('run_failed', request.taskId)
    } finally {
      active = null
    }
  }

  function cancel(taskId: string): void {
    if (active?.taskId === taskId) active.controller.abort()
    else fail('unknown_task', taskId)
  }

  return {
    handle(request: HostRequest): Promise<void> {
      if (request.type === 'start') return start(request)
      if (request.type === 'cancel') cancel(request.taskId)
      else active?.controller.abort()
      return Promise.resolve()
    },
    rejectBadMessage(): void {
      fail('bad_message')
    },
    isBusy(): boolean {
      return active !== null
    }
  }
}
