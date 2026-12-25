import { z } from 'zod'

// Week 3 supports Markdown, plain text and PDF discovery. Only Markdown/TXT can be
// searched and read by line; PDFs are listed but return a structured "unsupported"
// result until the week 5 indexer supplies page extraction.

export const textFileExtensions = ['.md', '.markdown', '.txt'] as const
export const pdfFileExtensions = ['.pdf'] as const

export type FileKind = 'text' | 'pdf'

export function fileKindFor(path: string): FileKind | null {
  const lowered = path.toLowerCase()
  if (textFileExtensions.some((extension) => lowered.endsWith(extension))) return 'text'
  if (pdfFileExtensions.some((extension) => lowered.endsWith(extension))) return 'pdf'
  return null
}

export const listFilesInput = z.object({
  directory: z.string().optional()
})

export const listedFileSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['text', 'pdf'])
})

export const listFilesOutput = z.object({
  files: z.array(listedFileSchema),
  truncated: z.boolean()
})

export type ListFilesOutput = z.infer<typeof listFilesOutput>

export const searchDocsInput = z.object({
  query: z.string().min(1).max(200),
  limit: z.number().int().min(1).max(50).optional()
})

export const searchMatchSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive(),
  text: z.string()
})

export const searchDocsOutput = z.object({
  matches: z.array(searchMatchSchema),
  unsupported: z.array(z.object({ path: z.string().min(1), reason: z.string().min(1) })),
  truncated: z.boolean()
})

export type SearchDocsOutput = z.infer<typeof searchDocsOutput>

export const readChunkInput = z.object({
  path: z.string().min(1),
  start: z.number().int().positive(),
  end: z.number().int().positive()
})

export const readChunkOutput = z.discriminatedUnion('supported', [
  z.object({
    supported: z.literal(true),
    path: z.string().min(1),
    start: z.number().int().positive(),
    end: z.number().int().positive(),
    text: z.string(),
    truncated: z.boolean()
  }),
  z.object({
    supported: z.literal(false),
    path: z.string().min(1),
    reason: z.string().min(1)
  })
])

export type ReadChunkOutput = z.infer<typeof readChunkOutput>

export const proposeDraftInput = z.object({
  report: z.string().min(1).max(50_000),
  actions: z
    .array(
      z.object({
        task: z.string().min(1).max(500),
        owner: z.string().min(1).max(120).optional(),
        due: z.string().min(1).max(40).optional()
      })
    )
    .max(200)
})

export const proposeDraftOutput = z.object({
  accepted: z.literal(true),
  reportCharacters: z.number().int().nonnegative(),
  actionCount: z.number().int().nonnegative()
})
