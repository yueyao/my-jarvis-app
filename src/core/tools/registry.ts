import { ZodError, type z } from 'zod'
import { syncWorkspace } from '../indexer/sync.ts'
import type { IndexRepository } from '../storage/index-repo.ts'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import { agentRestriction, type RegisteredTool } from './risk.ts'
import {
  type RetrievalBudget,
  listFilesInput,
  proposeDraftInput,
  readChunkInput,
  searchDocsInput
} from './contracts.ts'
import { listFiles, maximumFiles } from './list-files.ts'
import { createProposeDraft } from './propose-draft.ts'
import { readChunk } from './read-chunk.ts'
import { searchDocs } from './search-docs.ts'

export { maximumFiles }
const defaultResultLimit = 20

/** The four tools are the only way the model can touch the workspace. */
export interface ToolContext {
  workspace: string
  captureDraft: (draft: ArtifactDraft) => void
  index?: IndexRepository
  truncated?: boolean
  budget?: RetrievalBudget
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
        limit: Math.min(limitOption(parsed.limit), context.budget?.parts ?? 50),
        ...(context.budget ? { characters: context.budget.characters } : {}),
        truncated: context.truncated ?? false,
        ...(context.index ? { index: context.index } : {})
      })
    },
    read_chunk: (input) =>
      readChunk(context.workspace, readChunkInput.parse(input), context.index, context.budget),
    propose_draft: (input) => proposeDraft(input)
  }

  return {
    /** Executes one tool call, converting every failure into a stable error shape. */
    execute(name: string, input: unknown): { ok: true; result: unknown } | ToolFailure {
      const handler = handlers[name]
      if (!handler || !Object.hasOwn(handlers, name))
        return { ok: false, code: 'unknown_tool', message: `Unknown tool: ${name}` }
      const restriction = agentRestriction(toolDefinitions.find((tool) => tool.name === name)?.risk)
      if (restriction) return restriction
      try {
        return { ok: true, result: handler(input) }
      } catch (error) {
        return describeFailure(error)
      }
    },
    definitions: toolDefinitions
  }
}

// Synchronize only after the plan gate. Never use a stale index after a failed sync.
export function createIndexedRegistry(
  context: ToolContext & { index: IndexRepository; verifyDraft: boolean }
) {
  const registry = createToolRegistry(context)
  return {
    definitions: registry.definitions,
    async execute(name: string, input: unknown) {
      if (
        name === 'search_docs' ||
        name === 'read_chunk' ||
        (name === 'propose_draft' && context.verifyDraft)
      ) {
        try {
          context.truncated = (await syncWorkspace(context.index)).truncated
        } catch {
          return {
            ok: false as const,
            code: 'index_failed',
            message: 'Workspace synchronization failed'
          }
        }
      }
      return registry.execute(name, input)
    }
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

export const toolDefinitions: RegisteredTool[] = [
  {
    name: 'list_files',
    risk: 'read',
    description:
      'List Markdown, text and PDF files in the workspace. Optionally scope to a subdirectory.',
    parameters: schemaOf(listFilesInput)
  },
  {
    name: 'search_docs',
    risk: 'read',
    description:
      'Search indexed Markdown, text and PDF pages. Results include a path, 1-based line or page position, and matching text.',
    parameters: schemaOf(searchDocsInput)
  },
  {
    name: 'read_chunk',
    risk: 'read',
    description: 'Read an inclusive 1-based line range or PDF page range from indexed content.',
    parameters: schemaOf(readChunkInput)
  },
  {
    name: 'propose_draft',
    risk: 'read',
    description:
      'Submit the final report and action list as a draft for user approval. This does not write files. Call it once the evidence is sufficient.',
    parameters: schemaOf(proposeDraftInput)
  }
]
