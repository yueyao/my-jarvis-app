import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { TaskEvent } from '../../src/shared/domain-types.ts'
import { normalizeEvents } from './event-snapshot.ts'

export const scenarios = [
  {
    fixture: '01-orchard-weekly',
    template: 'weekly_report',
    request: 'Summarize the workspace.',
    plan: '查找项目进展',
    action: 'Mira · 2026-12-01',
    quote: 'Offline import processed all 48 sample records.',
    snapshot: 'tool-round-trip',
    corrections: 0
  },
  {
    fixture: '09-sundial-meeting',
    template: 'meeting_followup',
    request: '整理 Sundial 会议跟进',
    plan: '核对会议纪要',
    action: 'Casey · 2026-11-30',
    quote: 'The group approved a two-day test window.',
    snapshot: 'meeting-evidence',
    corrections: 2
  },
  {
    fixture: '08-fen-weekly',
    template: 'weekly_report',
    request: '整理 Fen 周报',
    plan: '核对 Fen 简报',
    action: 'Dara · 2026-12-03',
    quote: 'Fen recorded 14 successful syncs. Dara will review retry timing by 2026-12-03.',
    snapshot: 'pdf',
    corrections: 0
  }
] as const
export type Scenario = (typeof scenarios)[number]

export function checkTimelineEvents(scenario: Scenario, events: TaskEvent[]) {
  const test = scenario.snapshot === 'pdf' ? 'indexed-run' : 'run-task'
  const file = new URL(
    `../../src/core/storage/${test}.electron.test.${scenario.snapshot}.events.json`,
    import.meta.url
  )
  assert.deepEqual(normalizeEvents(events), JSON.parse(readFileSync(file, 'utf8')))
}
