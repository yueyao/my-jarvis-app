import { citationLabel, citationsIn, type createEvidence } from '../../shared/evidence.ts'
import type { Citation } from '../../shared/citations.ts'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import { parseCitations, type TemplateId } from '../../shared/agent-templates.ts'
import { templates, type TemplateDefinition } from './templates.ts'

// Validates a finished draft against its template. A draft that fails here is sent back
// to the model as an observation instead of becoming an approval request, so the user
// receives a report with the required sections and citation syntax. Source accuracy
// still requires separate evaluation.

export interface DraftIssue {
  code:
    | 'unexpected_preamble'
    | 'empty_section'
    | 'missing_section'
    | 'unexpected_section'
    | 'duplicate_section'
    | 'section_order'
    | 'unobserved_citation'
    | 'invalid_citation'
    | 'uncited_line'
    | 'uncited_action'
    | 'empty_report'
  detail: string
}

export interface DraftCheck {
  ok: boolean
  issues: DraftIssue[]
}

const heading = /^#{1,2}\s+(.+?)\s*$/

/** Splits the report into sections keyed by heading text, keeping the body lines. */
export function splitSections(report: string): Map<string, string[]> {
  const sections = new Map<string, string[]>()
  let current: string[] | null = null
  for (const line of report.split(/\r?\n/)) {
    const match = heading.exec(line)
    if (match?.[1]) {
      current = []
      sections.set(match[1], current)
      continue
    }
    current?.push(line)
  }
  return sections
}

function sectionHeadings(report: string): string[] {
  return report.split(/\r?\n/).flatMap((line) => {
    const match = heading.exec(line)
    return match?.[1] ? [match[1]] : []
  })
}

function checkHeadingStructure(definition: TemplateDefinition, report: string): DraftIssue[] {
  const actual = sectionHeadings(report)
  const issues: DraftIssue[] = []
  for (const section of actual) {
    if (!definition.sections.includes(section)) {
      issues.push({ code: 'unexpected_section', detail: `不支持的章节：${section}` })
    }
  }
  for (const section of definition.sections) {
    if (actual.filter((candidate) => candidate === section).length > 1) {
      issues.push({ code: 'duplicate_section', detail: `章节重复：${section}` })
    }
  }
  const expectedPresent = definition.sections.filter((section) => actual.includes(section))
  const actualPresent = actual.filter((section) => definition.sections.includes(section))
  if (expectedPresent.some((section, index) => section !== actualPresent[index])) {
    issues.push({
      code: 'section_order',
      detail: `章节顺序应为：${definition.sections.join('、')}`
    })
  }
  return issues
}

/** Every non-empty evidence line in an evidence section must carry a citation. */
function uncitedLine(section: string, body: string[]): DraftIssue[] {
  if (body.every((line) => !line.trim())) {
    return [{ code: 'empty_section', detail: `「${section}」为空，无资料时请写“暂无”。` }]
  }
  return body
    .filter((line) => line.trim() !== '' && line.trim() !== '暂无')
    .filter((line) => parseCitations(line).length === 0)
    .map((line) => ({
      code: 'uncited_line' as const,
      detail: `「${section}」中没有引用的行：${line.trim()}`
    }))
}

function checkSections(
  definition: TemplateDefinition,
  sections: Map<string, string[]>
): DraftIssue[] {
  return definition.sections.flatMap((section): DraftIssue[] => {
    const body = sections.get(section)
    if (!body) return [{ code: 'missing_section', detail: `缺少章节：${section}` }]
    return uncitedLine(section, body)
  })
}

export function checkDraft(
  draft: ArtifactDraft,
  template: TemplateId,
  evidence?: ReturnType<typeof createEvidence>,
  citationExists?: VerifyCitation
): DraftCheck {
  const definition = templates[template]
  const issues: DraftIssue[] = []
  if (draft.report.trim() === '') issues.push({ code: 'empty_report', detail: '报告为空' })
  if (
    sectionHeadings(draft.report).length &&
    !heading.test(draft.report.trimStart().split('\n')[0] ?? '')
  ) {
    issues.push({ code: 'unexpected_preamble', detail: '请从首个章节标题开始，移除前言。' })
  }
  issues.push(...checkHeadingStructure(definition, draft.report))
  issues.push(...checkSections(definition, splitSections(draft.report)))
  // Actions become the CSV rows; each one must point at where it was agreed.
  for (const action of draft.actions) {
    if (parseCitations(action.task).length === 0) {
      issues.push({ code: 'uncited_action', detail: `行动项缺少引用：${action.task}` })
    }
  }
  if (evidence) issues.push(...checkCitations(draft, evidence, citationExists))
  return { ok: issues.length === 0, issues }
}

type VerifyCitation = (citation: Citation) => boolean

function checkCitations(
  draft: ArtifactDraft,
  evidence: ReturnType<typeof createEvidence>,
  citationExists?: VerifyCitation
) {
  const issues: DraftIssue[] = []

  const citations = citationsIn(draft.report, ...draft.actions.map((action) => action.task))
  for (const citation of citations) {
    const excerpt = evidence.excerpt(citation)
    if (excerpt === null) {
      issues.push({
        code: 'unobserved_citation',
        detail: `缺少引用原文 [${citationLabel(citation)}]，请先读取对应内容或更正引用。`
      })
    } else if (citationExists && !citationExists(citation)) {
      issues.push({
        code: 'invalid_citation',
        detail: '引用位置不存在或已改变 [' + citationLabel(citation) + ']。'
      })
    }
  }
  return issues
}
