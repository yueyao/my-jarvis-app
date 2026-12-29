import { z } from 'zod'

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
