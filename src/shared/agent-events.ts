import { z } from 'zod'

// Payloads for the task events the Agent runtime appends. Task creation and
// status changes stay in the task repository, which owns the state machine;
// everything below describes what happened during one run.
const toolResultErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string()
})

export const actionItemSchema = z.object({
  task: z.string().min(1),
  owner: z.string().min(1).optional(),
  due: z.string().min(1).optional()
})

export type ActionItem = z.infer<typeof actionItemSchema>

export const artifactDraftSchema = z.object({
  report: z.string().min(1),
  actions: z.array(actionItemSchema).max(200)
})

export type ArtifactDraft = z.infer<typeof artifactDraftSchema>

export const guardReasons = [
  'max_steps',
  'step_timeout',
  'token_budget',
  'provider_error',
  'cancelled'
] as const

export type GuardReason = (typeof guardReasons)[number]

export const planSchema = z.strictObject({
  steps: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(12)
    .refine((steps) => new Set(steps).size === steps.length, 'Plan steps must be distinct')
})

export const agentEventPayloads = {
  plan_created: planSchema,
  step_started: z.object({ step: z.number().int().positive() }),
  model_text: z.object({ step: z.number().int().positive(), text: z.string() }),
  tool_called: z.object({
    step: z.number().int().positive(),
    callId: z.string().min(1),
    name: z.string().min(1),
    args: z.unknown()
  }),
  tool_result: z.object({
    step: z.number().int().positive(),
    callId: z.string().min(1),
    name: z.string().min(1),
    ok: z.boolean(),
    result: z.unknown().optional(),
    error: toolResultErrorSchema.optional()
  }),
  draft_proposed: z.object({
    step: z.number().int().positive(),
    report: z.string().min(1),
    actions: z.array(actionItemSchema)
  }),
  guard_triggered: z.object({
    guard: z.enum(guardReasons),
    step: z.number().int().positive(),
    detail: z.string()
  })
} as const satisfies Record<string, z.ZodType>

export type AgentEventType = keyof typeof agentEventPayloads

export function isAgentEventType(type: string): type is AgentEventType {
  return Object.hasOwn(agentEventPayloads, type)
}

/** Validates an event payload at a process boundary; throws on unknown types. */
export function parseAgentEvent(type: string, payload: unknown): unknown {
  if (!isAgentEventType(type)) throw new RangeError(`Unknown agent event type: ${type}`)
  return agentEventPayloads[type].parse(payload)
}
