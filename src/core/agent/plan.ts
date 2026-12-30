import { planSchema } from '../../shared/agent-events.ts'
import { agentRestriction, type RegisteredTool } from '../tools/risk.ts'
import type { ToolExecution } from './runtime.ts'

const submitPlan: RegisteredTool = {
  name: 'submit_plan',
  risk: 'read',
  description:
    'Submit a short user-facing list of intended actions once before reading files or drafting.',
  parameters: planSchema.toJSONSchema()
}

function invalid(message: string): ToolExecution {
  return { ok: false, code: 'invalid_argument', message }
}

// Planning is a runtime operation. It grants no additional workspace access.
export function withPlan(
  registry: {
    definitions: RegisteredTool[]
    execute(name: string, input: unknown): ToolExecution | Promise<ToolExecution>
  },
  record: (plan: { steps: string[] }) => void
) {
  let accepted = false
  return {
    definitions: [submitPlan, ...registry.definitions],
    execute(name: string, input: unknown): ToolExecution | Promise<ToolExecution> {
      if (name !== submitPlan.name) {
        if (!accepted) return invalid('Call submit_plan before any other tool.')
        return registry.execute(name, input)
      }
      const restriction = agentRestriction(submitPlan.risk)
      if (restriction) return restriction
      if (accepted)
        return invalid('A plan was already accepted. Continue with the workspace tools.')
      const parsed = planSchema.safeParse(input)
      if (!parsed.success) {
        return invalid(
          'Provide only steps, an array of 1–12 distinct nonempty strings of at most 200 characters each.'
        )
      }
      record(parsed.data)
      accepted = true
      return { ok: true, result: { accepted: true } }
    }
  }
}
