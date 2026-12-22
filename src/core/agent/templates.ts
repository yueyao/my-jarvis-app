import type { TemplateId } from '../../shared/agent-templates.ts'
import { templateLabels } from '../../shared/agent-templates.ts'

export interface TemplateDefinition {
  id: TemplateId
  label: string
  /** Appended to the system prompt; the tool contract is shared by both templates. */
  guidance: string
  /** Required top-level sections in the report, in order. */
  sections: readonly string[]
}

const commonRules = `First call submit_plan once with a short public list of actions, for example {"steps":["Find records","Check evidence","Draft report"]}. Use 1–12 distinct steps, each at most 200 characters. Do not include private reasoning.
Keep the required Chinese headings exactly as given. Write the plan and section bodies in the same language as the user's request.
Begin with the first heading, with no introduction. Use 暂无 for sections without evidence.
Every report line except headings and 暂无, and every action task string, must end with a citation in the form [file.md:L12] (Markdown/TXT line) or [brief.pdf:P3] (PDF page). Cite only exact paths and lines returned by successful search_docs or read_chunk calls in this task. For ranges like [notes.md:L2-L4], read every line in the range. Unsupported files and file listings provide no evidence.
Keep confirmed results, assigned actions and unapproved suggestions clearly separate.`

export const templates: Record<TemplateId, TemplateDefinition> = {
  weekly_report: {
    id: 'weekly_report',
    label: templateLabels.weekly_report,
    sections: ['本周进展', '风险与待决', '下一步'],
    guidance: `Produce a project weekly report with exactly these Markdown sections, in this order:
# 本周进展  — what was finished or decided, each line with its citation.
# 风险与待决  — open questions or unapproved items, each with its citation, or "暂无" when none.
# 下一步  — what happens next, each line with its citation.
Then pass every action with an owner and a due date to propose_draft as its own item.
${commonRules}`
  },
  meeting_followup: {
    id: 'meeting_followup',
    label: templateLabels.meeting_followup,
    sections: ['决议', '行动项', '待确认'],
    guidance: `Produce a meeting follow-up with exactly these Markdown sections, in this order:
# 决议  — decisions that were actually made, each with its citation.
# 行动项  — actions agreed in the meeting, each with its citation.
# 待确认  — items that were discussed but not agreed, each with its citation, or "暂无" when none.
Put every action with an owner and a due date into propose_draft as its own item.
${commonRules}`
  }
}

/** Builds the system prompt for a template: shared rules plus the template's structure. */
export function systemPromptFor(template: TemplateId, toolGuide: string): string {
  return `You are My Jarvis, a careful assistant working inside one user-authorized workspace.
${toolGuide}

${templates[template].guidance}`
}
