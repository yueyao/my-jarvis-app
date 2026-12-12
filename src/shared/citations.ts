import { z } from 'zod'

// A citation names a source the user can open: a workspace-relative path plus a
// line range (Markdown/TXT) or a page range (PDF). Week 3 only produces line
// citations; the page variant is fixed now so week 5 can change the extractor
// without changing the contract.
export const lineCitationSchema = z
  .object({
    path: z.string().min(1),
    kind: z.literal('line'),
    start: z.number().int().positive(),
    end: z.number().int().positive()
  })
  .refine((citation) => citation.end >= citation.start, {
    message: 'citation end must not precede start'
  })

export const pageCitationSchema = z
  .object({
    path: z.string().min(1),
    kind: z.literal('page'),
    start: z.number().int().positive(),
    end: z.number().int().positive()
  })
  .refine((citation) => citation.end >= citation.start, {
    message: 'citation end must not precede start'
  })

export const citationSchema = z.union([lineCitationSchema, pageCitationSchema])

export type Citation = z.infer<typeof citationSchema>
