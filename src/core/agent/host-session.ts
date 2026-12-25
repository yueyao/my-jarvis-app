import type { HostErrorCode, HostMessage, HostRequest } from '../../shared/host-protocol.ts'
import { hostProtocolVersion } from '../../shared/host-protocol.ts'
import { createDeepSeekProvider } from '../llm/deepseek.ts'
import type { Provider } from '../llm/provider.ts'
import type { createTaskRepository } from '../storage/task-repo.ts'
import { runTask } from './run-task.ts'
import type { RunKind } from './runtime.ts'

export const defaultSystemPrompt = `You are My Jarvis, a careful assistant working inside one user-authorized workspace.

Draft a weekly report or a meeting follow-up from the documents you find, and cite evidence with exact workspace-relative paths and line numbers.

Tools:
- list_files lists Markdown, text and PDF files.
- search_docs finds lines containing a phrase and returns their line numbers.
- read_chunk reads an inclusive line range.
- propose_draft submits the finished report and action list for approval. It writes nothing.

Rules:
- Never state a fact that you did not read from a file.
- Keep confirmed results, assigned actions and unapproved suggestions clearly separate.
- Give each action item the owner and due date exactly as written in the source, when present.
- PDF files return supported=false; say so instead of guessing their contents.
- Call propose_draft exactly once, when you have enough evidence.`

export interface HostSessionOptions {
  tasks: ReturnType<typeof createTaskRepository>
  emit(message: HostMessage): void
  /** Builds the model provider for a run; tests inject the scripted one. */
  provider?: (apiKey: string) => Provider
  systemPrompt?: string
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
  const provider = options.provider ?? ((apiKey: string) => createDeepSeekProvider({ apiKey }))
  const systemPrompt = options.systemPrompt ?? defaultSystemPrompt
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
        provider: provider(request.apiKey),
        workspace: request.workspace,
        taskId: request.taskId,
        systemPrompt,
        userMessage: request.request,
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
