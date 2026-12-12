import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fixtureRoot = new URL('../../eval/fixtures/', import.meta.url)

export interface WorkspaceFixture {
  /** Realpath of the temporary copy; always safe to pass to the path guard. */
  path: string
  remove(): void
}

/**
 * T5 (docs/testing.md): copies one eval fixture workspace into a temporary directory
 * so tests can modify it freely. eval/fixtures itself is never touched.
 */
export function createWorkspaceFixture(caseId: string): WorkspaceFixture {
  if (!/^\d{2}-[a-z-]+$/.test(caseId)) throw new Error(`Invalid fixture case id: ${caseId}`)
  const temporary = realpathSync(mkdtempSync(join(tmpdir(), 'jarvis-workspace-')))
  const path = join(temporary, caseId)
  cpSync(new URL(`${caseId}/`, fixtureRoot), path, { recursive: true })
  return {
    path,
    remove: () => rmSync(temporary, { recursive: true, force: true })
  }
}
