import type { ArtifactDraft } from '../../shared/agent-events.ts'
import {
  guardReasons,
  parseAgentEvent,
  type AgentEventType,
  type GuardReason
} from '../../shared/agent-events.ts'
import type { Provider } from '../llm/provider.ts'
import type { createTaskRepository } from '../storage/task-repo.ts'
import { createToolRegistry } from '../tools/registry.ts'
import { runAgent, type RunKind, type RuntimeLimits } from './runtime.ts'

export interface RunTaskOptions {
  tasks: ReturnType<typeof createTaskRepository>
  provider: Provider
  workspace: string
  taskId: string
  systemPrompt: string
  userMessage: string
  limits?: Partial<RuntimeLimits>
  signal?: AbortSignal
  /** Test hook (T6): throw after this many events so the host can simulate a crash. */
  crashAfterEvents?: number
}

export interface RunTaskResult {
  kind: RunKind
  events: number
}

export class CrashInjected extends Error {
  constructor() {
    super('Crash injected by the test harness')
    this.name = 'CrashInjected'
  }
}

/**
 * Drives one task end to end against the real task repository. Runtime callbacks
 * become `task_events` here and nowhere else, which keeps the event stream the
 * single source of truth and makes it the assertion target in tests.
 */
export async function runTask(options: RunTaskOptions): Promise<RunTaskResult> {
  const { tasks, taskId } = options
  let appended = 0
  let draft: ArtifactDraft | null = null
  let step = 0

  const append = (type: AgentEventType, payload: unknown) => {
    if (options.crashAfterEvents !== undefined && appended >= options.crashAfterEvents) {
      throw new CrashInjected()
    }
    tasks.appendEvent(taskId, type, parseAgentEvent(type, payload))
    appended += 1
  }

  const registry = createToolRegistry({
    workspace: options.workspace,
    captureDraft: (captured) => {
      draft = captured
    }
  })

  tasks.transition(taskId, 'RUNNING')
  let kind: RunKind
  try {
    kind = await runAgent({
      provider: options.provider,
      systemPrompt: options.systemPrompt,
      userMessage: options.userMessage,
      tools: registry.definitions,
      executeTool: (name, input) => registry.execute(name, input),
      currentDraft: () => draft,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.limits ? { limits: options.limits } : {}),
      onStepStart: (current) => {
        step = current
        append('step_started', { step })
      },
      onText: (current, text) => append('model_text', { step: current, text }),
      onToolCall: (current, call, args) =>
        append('tool_called', { step: current, callId: call.id, name: call.name, args }),
      onToolResult: (current, call, result) =>
        append(
          'tool_result',
          result.ok
            ? { step: current, callId: call.id, name: call.name, ok: true, result: result.result }
            : {
                step: current,
                callId: call.id,
                name: call.name,
                ok: false,
                error: { code: result.code, message: result.message }
              }
        )
    })
  } catch (error) {
    // A crash injection must leave the task RUNNING, exactly like a real process death.
    if (error instanceof CrashInjected) throw error
    tasks.transition(taskId, 'FAILED')
    throw error
  }

  finish(tasks, taskId, kind, step, append)
  return { kind, events: appended }
}

function finish(
  tasks: RunTaskOptions['tasks'],
  taskId: string,
  kind: RunKind,
  step: number,
  append: (type: AgentEventType, payload: unknown) => void
): void {
  if (kind.kind === 'draft') {
    append('draft_proposed', {
      step,
      report: kind.draft.report,
      actions: kind.draft.actions
    })
    tasks.transition(taskId, 'AWAITING_APPROVAL')
    return
  }
  if (kind.kind === 'failed') {
    append('guard_triggered', { guard: guardOf(kind.code), step, detail: kind.detail })
    tasks.transition(taskId, 'FAILED')
    return
  }
  tasks.transition(taskId, 'CANCELLED')
}

function guardOf(code: string): GuardReason {
  return (guardReasons as readonly string[]).includes(code)
    ? (code as GuardReason)
    : 'provider_error'
}
