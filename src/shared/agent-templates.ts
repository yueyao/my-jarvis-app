import { z } from 'zod'

// The two report templates, shared by the renderer, the IPC boundary and the Agent host.
export const templateIds = ['weekly_report', 'meeting_followup'] as const

export type TemplateId = (typeof templateIds)[number]

export const templateLabels: Record<TemplateId, string> = {
  weekly_report: '项目周报',
  meeting_followup: '会议跟进'
}

/** [notes.md:L3] for line sources, [brief.pdf:P2] for page sources. */
const citationPattern = /\[([^[\]\r\n]+?):([LP])(\d+)(?:-\2?(\d+))?\]/g

export interface ParsedCitation {
  path: string
  kind: 'line' | 'page'
  position: number
  end: number
}

const validPosition = (value: number) => Number.isSafeInteger(value) && value > 0

export function* citationMatches(text: string) {
  for (const match of text.matchAll(citationPattern)) {
    const [, path, kind, first, last] = match
    if (!path) continue
    const position = Number(first)
    const end = Number(last ?? first)
    if (!validPosition(position) || !validPosition(end) || end < position) continue
    const citation: ParsedCitation = { path, kind: kind === 'L' ? 'line' : 'page', position, end }
    yield { citation, offset: match.index, raw: match[0] }
  }
}

export function parseCitations(text: string): ParsedCitation[] {
  return Array.from(citationMatches(text), (match) => match.citation)
}

export const templateRequestSchema = z.object({
  template: z.enum(templateIds),
  request: z.string().trim().min(1).max(4_000)
})

export type TemplateRequest = z.infer<typeof templateRequestSchema>
