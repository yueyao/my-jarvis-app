import { z } from 'zod'
import { taskIdSchema } from './task-input.ts'

export const outputFolder = 'Jarvis-Output'
export const deliveryDirectory = (taskId: string) => outputFolder + '/' + taskIdSchema.parse(taskId)
export const approvalRequest = z.strictObject({
  taskId: taskIdSchema,
  draftSequence: z.number().int().positive(),
  decision: z.enum(['approve', 'reject'])
})
export type ApprovalRequest = z.infer<typeof approvalRequest>
export type ApprovalResult = { status: 'COMPLETED'; directory: string } | { status: 'REJECTED' }

export const actionHeaders = ['行动项', '负责人', '截止日期'] as const

// Quoting alone doesn't stop spreadsheet programs interpreting cells as formulas.
export function spreadsheetText(value = '') {
  return /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(value) ? "'" + value : value
}
