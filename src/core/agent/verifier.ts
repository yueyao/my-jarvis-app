import type { createEvidence } from '../../shared/evidence.ts'
import type { Citation } from '../../shared/citations.ts'
import type { IndexRepository } from '../storage/index-repo.ts'

// An observed location may have changed between reading a file and submitting
// the draft. Compare each excerpt with that same line or page in the fresh index.
export function verifiesSource(
  index: IndexRepository,
  citation: Citation,
  evidence: ReturnType<typeof createEvidence>
) {
  const parts = index.parts(citation.path, citation.start, citation.end)
  return (
    parts.length === citation.end - citation.start + 1 &&
    parts.every(
      (part, offset) =>
        part.kind === citation.kind &&
        part.position === citation.start + offset &&
        evidence.matches(citation.path, part.position, part.text)
    )
  )
}
