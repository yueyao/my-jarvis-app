import type { ArtifactDraft } from '../src/shared/agent-events.ts'
import type { TemplateId } from '../src/shared/agent-templates.ts'
import { citationsIn, createEvidence } from '../src/shared/evidence.ts'
import type { Citation } from '../src/shared/citations.ts'
import { checkDraft } from '../src/core/agent/draft-check.ts'

interface ExpectedQuote {
  path: string
  kind: 'line' | 'page'
  position: number
  quote: string
}

// Compare observations with independently extracted fixture contents. A valid
// citation need not contain a complete rubric quote, so count both separately.
export function scoreDraft(
  template: TemplateId,
  draft: ArtifactDraft | null,
  documents: ReadonlyMap<string, string[]>,
  observations: unknown[],
  expected: readonly ExpectedQuote[]
) {
  const evidence = createEvidence()
  for (const payload of observations) evidence.record(payload)
  const citations = draft
    ? citationsIn(draft.report, ...draft.actions.map((action) => action.task))
    : []
  const valid = citations.filter((ref) => {
    const source = documents.get(ref.path)
    const excerpt = evidence.excerpt(ref)
    if (!source || !excerpt) return false
    return excerpt.split('\n').every((_, offset) => {
      const current = source[ref.start - 1 + offset]
      return current !== undefined && evidence.matches(ref.path, ref.start + offset, current)
    })
  })
  const covered = expected.filter(({ path, kind, position, quote }) => {
    const ref: Citation = { path, kind, start: position, end: position }
    return (
      valid.some(
        (item) =>
          item.path === path && item.kind === kind && item.start <= position && item.end >= position
      ) && evidence.excerpt(ref)?.includes(quote)
    )
  }).length
  const structure = Boolean(draft && draft.actions.length && checkDraft(draft, template).ok)
  return {
    passed:
      structure &&
      valid.length === citations.length &&
      valid.length > 0 &&
      covered === expected.length,
    structure,
    supported: valid.length,
    citations: citations.length,
    covered,
    expected: expected.length
  }
}
