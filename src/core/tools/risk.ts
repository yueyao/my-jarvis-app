import type { ToolDefinition } from '../llm/provider.ts'

export type ToolRisk = 'read' | 'write' | 'external'
export type RegisteredTool = ToolDefinition & { risk: ToolRisk }

// Risk describes effects on the workspace and external systems. Recording
// a plan or draft changes only the local audit history. No tool arguments
// can grant approval. The main process owns the separate delivery operation.
export function agentRestriction(risk: ToolRisk | undefined) {
  if (risk === 'read') return null
  return {
    ok: false as const,
    code: 'approval_required',
    message: 'Only a user decision in the app can authorize this operation.'
  }
}
