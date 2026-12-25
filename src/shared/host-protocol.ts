import { z } from 'zod'
import { templateIds } from './agent-templates.ts'

// Messages between the main process and the Agent host (ADR-0003), exchanged over a
// MessagePort. Both sides parse every message they receive; a message with another
// protocol version is rejected rather than guessed at.
export const hostProtocolVersion = 1

const taskId = z.string().min(1)

export const hostRequestSchema = z.discriminatedUnion('type', [
  z.object({
    v: z.literal(hostProtocolVersion),
    type: z.literal('start'),
    taskId,
    workspace: z.string().min(1),
    template: z.enum(templateIds),
    request: z.string().min(1).max(4_000),
    // Decrypted in the main process; the host keeps it in memory only.
    apiKey: z.string().min(1)
  }),
  z.object({ v: z.literal(hostProtocolVersion), type: z.literal('cancel'), taskId }),
  z.object({ v: z.literal(hostProtocolVersion), type: z.literal('shutdown') })
])

export type HostRequest = z.infer<typeof hostRequestSchema>

export const hostOutcomes = ['awaiting_approval', 'failed', 'cancelled'] as const

export const hostErrorCodes = [
  'bad_message', // could not parse a request
  'busy', // a task is already running in this host
  'unknown_task', // cancel for a task this host is not running
  'run_failed' // the run threw outside the runtime's own error handling
] as const

export type HostErrorCode = (typeof hostErrorCodes)[number]

export const hostMessageSchema = z.discriminatedUnion('type', [
  z.object({ v: z.literal(hostProtocolVersion), type: z.literal('ready') }),
  // Sent after each committed event so main can push timeline updates without polling.
  z.object({
    v: z.literal(hostProtocolVersion),
    type: z.literal('event'),
    taskId,
    sequence: z.number().int().positive()
  }),
  z.object({
    v: z.literal(hostProtocolVersion),
    type: z.literal('finished'),
    taskId,
    outcome: z.enum(hostOutcomes)
  }),
  z.object({
    v: z.literal(hostProtocolVersion),
    type: z.literal('error'),
    code: z.enum(hostErrorCodes),
    taskId: taskId.optional()
  })
])

export type HostMessage = z.infer<typeof hostMessageSchema>
