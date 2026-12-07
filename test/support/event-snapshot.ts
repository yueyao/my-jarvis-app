import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { TaskEvent } from '../../src/shared/domain-types.ts'

// T4 (docs/testing.md): compare a task's event stream against a committed snapshot
// after normalizing timestamps and UUIDs, so the assertion is about behavior.
const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const timePattern = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g

export interface EventSnapshot {
  file: string
  compare(events: TaskEvent[]): void
}

function normalizeText(text: string): string {
  const ids = new Map<string, string>()
  return text.replace(timePattern, '<time>').replace(uuidPattern, (match) => {
    const existing = ids.get(match)
    if (existing) return existing
    const replacement = `<id-${ids.size + 1}>`
    ids.set(match, replacement)
    return replacement
  })
}

export function normalizeEvents(events: TaskEvent[]): unknown[] {
  return JSON.parse(normalizeText(JSON.stringify(events))) as unknown[]
}

/**
 * Snapshots live next to the test file as `<test file>.<name>.events.json`.
 * UPDATE_SNAPSHOTS=1 writes them; otherwise a missing or different snapshot fails.
 */
export function createEventSnapshot(testFile: string, name: string): EventSnapshot {
  const file = join(dirname(testFile), `${basename(testFile, '.ts')}.${name}.events.json`)
  const update = process.env.UPDATE_SNAPSHOTS === '1'
  return {
    file,
    compare(events: TaskEvent[]): void {
      const actual = normalizeEvents(events)
      if (update) {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`)
        return
      }
      if (!existsSync(file)) {
        assert.fail(
          `Missing event snapshot ${file}. Re-run with UPDATE_SNAPSHOTS=1 and review the diff.`
        )
      }
      const expected: unknown = JSON.parse(readFileSync(file, 'utf8'))
      assert.deepEqual(actual, expected, `Event snapshot changed: ${file}`)
    }
  }
}
