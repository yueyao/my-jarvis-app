import type Database from 'better-sqlite3'
import { disclosureVersion, type ConsentState, type ConsentStatus } from '../../shared/consent.ts'

export class ConsentRequiredError extends Error {
  readonly state: Exclude<ConsentState, 'granted'>

  constructor(state: Exclude<ConsentState, 'granted'>) {
    super(`Consent to send workspace data is ${state}`)
    this.name = 'ConsentRequiredError'
    this.state = state
  }
}

interface LatestEvent {
  action: 'granted' | 'revoked'
  version: number
}

// Consent is an append-only log per workspace; the latest event decides the current state.
export function createConsentRepository(db: Database.Database, currentVersion = disclosureVersion) {
  const latest = db.prepare<[string], LatestEvent>(`
    SELECT action, disclosure_version AS version FROM consent_events
    WHERE workspace_id = ? ORDER BY id DESC LIMIT 1
  `)
  const append = db.prepare<[string, string, number, string]>(`
    INSERT INTO consent_events (workspace_id, action, disclosure_version, created_at)
    VALUES (?, ?, ?, ?)
  `)

  function state(workspaceId: string): ConsentState {
    const event = latest.get(workspaceId)
    if (!event) return 'missing'
    if (event.action === 'revoked') return 'revoked'
    return event.version < currentVersion ? 'outdated' : 'granted'
  }

  const status = (workspaceId: string): ConsentStatus => ({
    workspaceId,
    state: state(workspaceId)
  })

  const record = db.transaction((workspaceId: string, action: 'granted' | 'revoked') => {
    const current = state(workspaceId)
    // Only real changes are logged: granting twice or revoking nothing adds no event.
    const changes =
      action === 'granted' ? current !== 'granted' : current === 'granted' || current === 'outdated'
    if (changes) append.run(workspaceId, action, currentVersion, new Date().toISOString())
    return status(workspaceId)
  })

  return {
    status,
    grant(workspaceId: string, version: number): ConsentStatus {
      if (version !== currentVersion) {
        throw new RangeError(`Consent must confirm disclosure version ${currentVersion}`)
      }
      return record.immediate(workspaceId, 'granted')
    },
    revoke: (workspaceId: string) => record.immediate(workspaceId, 'revoked'),
    // Call before sending any workspace data to the model.
    require(workspaceId: string): void {
      const current = state(workspaceId)
      if (current !== 'granted') throw new ConsentRequiredError(current)
    }
  }
}
