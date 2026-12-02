import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createSecretStore, type Cipher } from './secret-store.ts'

const syntheticKey = 'sk-synthetic-0000-test-key'

// Reversible stand-in for safeStorage whose output never contains the plaintext.
function fakeCipher(available = true): Cipher {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plainText) => Buffer.from(plainText, 'utf8').reverse(),
    decryptString: (encrypted) => Buffer.from(encrypted).reverse().toString('utf8')
  }
}

function setup(t: TestContext, cipher = fakeCipher()) {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-secrets-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'secrets', 'deepseek-api-key.bin')
  return { directory, file, store: createSecretStore(cipher, file) }
}

test('reports a missing key before anything is saved', (t) => {
  const { store } = setup(t)
  assert.deepEqual(store.status(), { state: 'missing' })
  assert.equal(store.read(), null)
})

test('saves only ciphertext, owner-readable, and reads the key back', (t) => {
  const { file, store } = setup(t)

  assert.deepEqual(store.save(syntheticKey), { state: 'configured', lastFour: '-key' })
  assert.equal(store.read(), syntheticKey)
  assert.doesNotMatch(readFileSync(file).toString('utf8'), /synthetic/)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(join(file, '..')), ['deepseek-api-key.bin'], 'no temp file left')
})

test('replaces a saved key and clears it', (t) => {
  const { store } = setup(t)
  store.save(syntheticKey)

  assert.deepEqual(store.save('sk-synthetic-other-9999'), { state: 'configured', lastFour: '9999' })
  assert.deepEqual(store.clear(), { state: 'missing' })
  assert.deepEqual(store.clear(), { state: 'missing' }, 'clearing twice is harmless')
})

test('reports a key that can no longer be decrypted as unreadable', (t) => {
  const cipher = fakeCipher()
  const { store } = setup(t, cipher)
  store.save(syntheticKey)
  cipher.decryptString = () => {
    throw new Error('synthetic keychain failure')
  }

  assert.deepEqual(store.status(), { state: 'unreadable' })
  assert.equal(store.read(), null)
  assert.deepEqual(store.clear(), { state: 'missing' })
})

test('treats a ciphertext that decrypts to nothing as unreadable', (t) => {
  const { file, store } = setup(t)
  store.save(syntheticKey)
  writeFileSync(file, Buffer.alloc(0))
  assert.deepEqual(store.status(), { state: 'unreadable' })
  assert.equal(store.read(), null)
})

test('refuses to save without OS encryption and never falls back to plaintext', (t) => {
  const { directory, store } = setup(t, fakeCipher(false))

  assert.deepEqual(store.status(), { state: 'unavailable' })
  assert.throws(() => store.save(syntheticKey), /Encryption is unavailable/)
  assert.deepEqual(readdirSync(directory), [])
})

test('surfaces read errors other than a missing file', (t) => {
  const { directory } = setup(t)
  const store = createSecretStore(fakeCipher(), directory)
  assert.throws(() => store.status(), /EISDIR/)
})
