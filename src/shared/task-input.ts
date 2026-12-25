import { z } from 'zod'
import { templateRequestSchema } from './agent-templates.ts'

// Validated at the IPC boundary and again in the task handlers.
export const createTaskInputSchema = z.strictObject({
  workspaceId: z.uuid(),
  template: templateRequestSchema.shape.template,
  request: templateRequestSchema.shape.request
})

export const taskIdSchema = z.uuid()
export const workspaceIdSchema = z.uuid()
