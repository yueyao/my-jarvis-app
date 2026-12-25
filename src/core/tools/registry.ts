import { ZodError, type z } from 'zod'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import type { ToolDefinition } from '../llm/provider.ts'
import { listFilesInput, proposeDraftInput, readChunkInput, searchDocsInput } from './contracts.ts'
import { listFiles } from './list-files.ts'
import { createProposeDraft } from './propose-draft.ts'
import { readChunk } from './read-chunk.ts'
import { searchDocs } from './search-docs.ts'

export const maximumFiles = 500
const defaultResultLimit = 20

/** The four tools are the only way the model can touch the workspace. */
export interface ToolContext {
  workspace: string
  captureDraft: (draft: ArtifactDraft) => void
}

function limitOption(value: number | undefined) {
  return value ?? defaultResultLimit
}

export function createToolRegistry(context: ToolContext) {
  const proposeDraft = createProposeDraft(context.captureDraft)

  const handlers: Record<string, (input: unknown) => unknown> = {
    list_files: (input) => {
      const parsed = listFilesInput.parse(input)
      return listFiles(context.workspace, {
        ...(parsed.directory === undefined ? {} : { directory: parsed.directory }),
        limit: maximumFiles
      })
    },
    search_docs: (input) => {
      const parsed = searchDocsInput.parse(input)
      return searchDocs(context.workspace, {
        query: parsed.query,
        limit: limitOption(parsed.limit)
      })
    },
    read_chunk: (input) => readChunk(context.workspace, readChunkInput.parse(input)),
    propose_draft: (input) => proposeDraft(input)
  }

  return {
    /** Executes one tool call, converting every failure into a stable error shape. */
    execute(name: string, input: unknown): { ok: true; result: unknown } | ToolFailure {
      const handler = handlers[name]
      if (!handler) return { ok: false, code: 'unknown_tool', message: `Unknown tool: ${name}` }
      try {
        return { ok: true, result: handler(input) }
      } catch (error) {
        return describeFailure(error)
      }
    },
    definitions: toolDefinitions
  }
}

type ToolFailure = { ok: false; code: string; message: string }

// Filesystem errors carry absolute paths (and so the user's home directory) in their
// message. Tool failures go into task_events and back to the model, so only fixed,
// path-free text leaves this function.
const filesystemMessages: Record<string, string> = {
  ENOENT: 'The file or directory does not exist in the workspace',
  ENOTDIR: 'The path is not a directory',
  EISDIR: 'The path is a directory, not a file',
  EACCES: 'The file cannot be read'
}

function describeFailure(error: unknown): ToolFailure {
  if (error instanceof ZodError) {
    return { ok: false, code: 'invalid_argument', message: error.message }
  }
  if (error instanceof RangeError) {
    return { ok: false, code: 'invalid_argument', message: error.message }
  }
  const code = filesystemCode(error)
  if (code) {
    const message = filesystemMessages[code] ?? 'The file could not be accessed'
    return { ok: false, code: 'invalid_argument', message }
  }
  return { ok: false, code: 'tool_failed', message: 'The tool failed unexpectedly' }
}

function filesystemCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  return typeof error.code === 'string' ? error.code : null
}

/** JSON Schema handed to the model, derived from the same Zod schemas that validate input. */
function schemaOf(schema: z.ZodType): Record<string, unknown> {
  return schema.toJSONSchema()
}

export const toolDefinitions: ToolDefinition[] = [
  {
    name: 'list_files',
    description:
      'List Markdown, text and PDF files in the workspace. Optionally scope to a subdirectory.',
    parameters: schemaOf(listFilesInput)
  },
  {
    name: 'search_docs',
    description:
      'Case-insensitive substring search over Markdown and text files. Returns matching lines with path and line number. PDFs are reported as unsupported.',
    parameters: schemaOf(searchDocsInput)
  },
  {
    name: 'read_chunk',
    description:
      'Read an inclusive 1-based line range from a Markdown or text file. PDFs return supported=false until page extraction ships.',
    parameters: schemaOf(readChunkInput)
  },
  {
    name: 'propose_draft',
    description:
      'Submit the final report and action list as a draft for user approval. This does not write files. Call it once the evidence is sufficient.',
    parameters: schemaOf(proposeDraftInput)
  }
]
