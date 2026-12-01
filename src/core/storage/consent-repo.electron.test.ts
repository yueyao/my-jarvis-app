import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type Database from 'better-sqlite3'
import { ConsentRequiredError, createConsentRepository } from './consent-repo.ts'
import { openDatabase } from './db.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'

function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-consent-'))
  const db = openDatabase(join(directory, 'jarvis.sqlite'))
  t.after(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const workspace = createWorkspaceRepository(db).save('/synthetic/workspace')
  return { db, directory, workspaceId: workspace.id, consents: createConsentRepository(db) }
}

const actions = (db: Database.Database, workspaceId: string) =>
  db
    .prepare<[string], { action: string; version: number }>(
      `SELECT action, disclosure_version AS version FROM consent_events
       WHERE workspace_id = ? ORDER BY id`
    )
    .all(workspaceId)

test('requires consent until the workspace is granted', (t) => {
  const { workspaceId, consents } = setup(t)

  assert.deepEqual(consents.status(workspaceId), { workspaceId, state: 'missing' })
  assert.throws(
    () => consents.require(workspaceId),
    (error) => error instanceof ConsentRequiredError && error.state === 'missing'
  )
  assert.deepEqual(consents.grant(workspaceId, 1), { workspaceId, state: 'granted' })
  assert.doesNotThrow(() => consents.require(workspaceId))
})

test('logs only real changes and keeps revocations as history', (t) => {
  const { db, workspaceId, consents } = setup(t)

  consents.revoke(workspaceId)
  consents.grant(workspaceId, 1)
  consents.grant(workspaceId, 1)
  assert.deepEqual(consents.revoke(workspaceId), { workspaceId, state: 'revoked' })
  consents.revoke(workspaceId)
  assert.throws(
    () => consents.require(workspaceId),
    (error) => error instanceof ConsentRequiredError && error.state === 'revoked'
  )
  assert.deepEqual(actions(db, workspaceId), [
    { action: 'granted', version: 1 },
    { action: 'revoked', version: 1 }
  ])
})

test('asks again when the disclosure version changes', (t) => {
  const { db, workspaceId, consents } = setup(t)
  consents.grant(workspaceId, 1)

  const newer = createConsentRepository(db, 2)
  assert.deepEqual(newer.status(workspaceId), { workspaceId, state: 'outdated' })
  assert.throws(
    () => newer.require(workspaceId),
    (error) => error instanceof ConsentRequiredError && error.state === 'outdated'
  )
  assert.throws(() => newer.grant(workspaceId, 1), /disclosure version 2/)
  assert.deepEqual(newer.revoke(workspaceId), { workspaceId, state: 'revoked' })
  assert.deepEqual(newer.grant(workspaceId, 2), { workspaceId, state: 'granted' })
  assert.deepEqual(actions(db, workspaceId), [
    { action: 'granted', version: 1 },
    { action: 'revoked', version: 2 },
    { action: 'granted', version: 2 }
  ])
})

test('keeps consent per workspace and persists it across reopening', (t) => {
  const { db, directory, workspaceId, consents } = setup(t)
  const other = createWorkspaceRepository(db).save('/synthetic/other')
  consents.grant(workspaceId, 1)
  assert.equal(consents.status(other.id).state, 'missing')
  db.close()

  const reopened = openDatabase(join(directory, 'jarvis.sqlite'))
  try {
    assert.equal(createConsentRepository(reopened).status(workspaceId).state, 'granted')
  } finally {
    reopened.close()
  }
})

test('rejects unknown workspaces and edits to the consent log', (t) => {
  const { db, workspaceId, consents } = setup(t)
  assert.throws(
    () => consents.grant('00000000-0000-4000-8000-00000000ffff', 1),
    /FOREIGN KEY constraint failed/
  )
  consents.grant(workspaceId, 1)
  assert.throws(
    () => db.exec("UPDATE consent_events SET action = 'revoked'"),
    /Consent events are append-only/
  )
  assert.throws(() => db.exec('DELETE FROM consent_events'), /Consent events are append-only/)
  assert.equal(consents.status(workspaceId).state, 'granted')
})
