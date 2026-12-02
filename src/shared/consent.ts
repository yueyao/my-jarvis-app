import { z } from 'zod'

// What the user agrees to before workspace data is sent to DeepSeek. Bump the version whenever
// the lists change, so every workspace has to be confirmed again.
export const disclosureVersion = 1

export const disclosure = {
  recipient: 'DeepSeek（api.deepseek.com）',
  sent: [
    '你输入的任务描述',
    '检索命中的文本片段，以及它们在工作区中的相对路径和行号',
    '工具调用的结果，例如工作区内的文件列表',
    '应用内置的系统提示词'
  ],
  notSent: ['未被检索命中的文件内容', '工作区以外的任何文件']
} as const

export type ConsentState =
  | 'granted' // confirmed the current disclosure
  | 'missing' // never confirmed
  | 'outdated' // confirmed an older disclosure
  | 'revoked'

export interface ConsentStatus {
  workspaceId: string
  state: ConsentState
}

export const workspaceIdSchema = z.uuid()

export const grantConsentSchema = z.strictObject({
  workspaceId: workspaceIdSchema,
  disclosureVersion: z.literal(disclosureVersion)
})

export type GrantConsentRequest = z.infer<typeof grantConsentSchema>
