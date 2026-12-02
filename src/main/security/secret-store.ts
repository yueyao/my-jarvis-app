import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ApiKeyStatus } from '../../shared/api-key'

// The subset of Electron safeStorage used here, injected so the store runs under plain Node.
export interface Cipher {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export type SecretStore = ReturnType<typeof createSecretStore>

function readCiphertext(file: string): Buffer | null {
  try {
    return readFileSync(file)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

// Stores API keys as ciphertext using Electron safeStorage. Plaintext never touches disk.
export function createSecretStore(cipher: Cipher, file: string) {
  function decrypt(ciphertext: Buffer): string | null {
    try {
      return cipher.decryptString(ciphertext) || null
    } catch {
      return null
    }
  }

  function read(): string | null {
    const ciphertext = readCiphertext(file)
    return ciphertext && decrypt(ciphertext)
  }

  function status(): ApiKeyStatus {
    if (!cipher.isEncryptionAvailable()) return { state: 'unavailable' }
    const ciphertext = readCiphertext(file)
    if (!ciphertext) return { state: 'missing' }
    const key = decrypt(ciphertext)
    return key ? { state: 'configured', lastFour: key.slice(-4) } : { state: 'unreadable' }
  }

  function save(key: string): ApiKeyStatus {
    if (!cipher.isEncryptionAvailable()) throw new Error('Encryption is unavailable')
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, cipher.encryptString(key), { mode: 0o600 })
    renameSync(temporary, file)
    return status()
  }

  function clear(): ApiKeyStatus {
    rmSync(file, { force: true })
    return status()
  }

  return { read, status, save, clear }
}
