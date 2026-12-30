import { createEvidence } from '../../shared/evidence.ts'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import {
  guardReasons,
  parseAgentEvent,
  type AgentEventType,
  type GuardReason
} from '../../shared/agent-events.ts'
import type { Provider } from '../llm/provider.ts'
import { verifiesSource } from './verifier.ts'
import type { createTaskRepository } from '../storage/task-repo.ts'
import type { RetrievalBudget } from '../tools/contracts.ts'
import { createIndexedRegistry } from '../tools/registry.ts'
import { runAgent, type RunKind, type RuntimeLimits } from './runtime.ts'
import { withPlan } from './plan.ts'
import { checkDraft } from './draft-check.ts'
import type { TemplateId } from '../../shared/agent-templates.ts'

export interface RunTaskOptions {
  tasks: ReturnType<typeof createTaskRepository>
  provider: Provider
  workspace: string
  taskId: string
  systemPrompt: string
  userMessage: string
  /** When set, the draft is checked against this template before it can be approved. */
  template?: TemplateId
  limits?: Partial<RuntimeLimits>
  budget?: RetrievalBudget
  signal?: AbortSignal
  /** Called after each event commits, with its sequence; the host forwards it to main. */
  onEventAppended?(sequence: number): void
}

export interface RunTaskResult {
  kind: RunKind
  events: number
}

/**
 * Drives one task end to end against the real task repository. Runtime callbacks
 * become `task_events` here and nowhere else, which keeps the event stream the
 * single source of truth and makes it the assertion target in tests.
 */
export async function runTask(options: RunTaskOptions): Promise<RunTaskResult> {
  const { tasks, taskId } = options
  const evidence = createEvidence()
  let appended = 0
  let draft: ArtifactDraft | null = null
  let step = 0

  const append = (type: AgentEventType, payload: unknown) => {
    const sequence = tasks.appendEvent(taskId, type, parseAgentEvent(type, payload))
    if (type === 'tool_result') evidence.record(payload)
    appended += 1
    options.onEventAppended?.(sequence)
  }

  const index = tasks.indexForTask(taskId)
  const registry = createIndexedRegistry({
    index,
    verifyDraft: Boolean(options.template),
    ...(options.budget ? { budget: options.budget } : {}),
    workspace: options.workspace,
    captureDraft: (captured) => {
      const check = options.template
        ? checkDraft(captured, options.template, evidence, (citation) =>
            verifiesSource(index, citation, evidence)
          )
        : null
      if (check && !check.ok) {
        throw new RangeError(
          `Draft rejected. ${check.issues.map((issue) => issue.detail).join('\n')}\nFix every issue and call propose_draft again.`
        )
      }
      draft = captured
    }
  })

  const tools = options.template
    ? withPlan(registry, (plan) => append('plan_created', plan))
    : registry

  tasks.transition(taskId, 'RUNNING')
  let kind: RunKind
  try {
    if (options.workspace !== index.root) throw new RangeError('Task workspace mismatch')
    kind = await runAgent({
      provider: options.provider,
      systemPrompt: options.systemPrompt,
      userMessage: options.userMessage,
      tools: tools.definitions.map(({ name, description, parameters }) => ({
        name,
        description,
        parameters
      })),
      executeTool: (name, input) => tools.execute(name, input),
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
            ? {
                step: current,
                callId: call.id,
                name: call.name,
                ok: true,
                result: result.result
              }
            : {
                step: current,
                callId: call.id,
                name: call.name,
                ok: false,
                error: { code: result.code, message: result.message }
              }
        )
    })
    finish(tasks, taskId, kind, step, append)
  } catch (error) {
    markFailed(tasks, taskId)
    throw error
  }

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

// Best effort: if the database is what failed, the original error is the one to report,
// and the task stays RUNNING for restart recovery like any other host crash.
function markFailed(tasks: RunTaskOptions['tasks'], taskId: string): void {
  try {
    tasks.transition(taskId, 'FAILED')
  } catch {
    // Keep the original error.
  }
}
