import { z } from 'zod'

// A DeepSeek API key as entered by the user: printable ASCII without spaces.
export const apiKeySchema = z
  .string()
  .max(256)
  .regex(/^[\x21-\x7e]+$/)

// What the renderer may know about the stored key. It never receives the key itself.
export type ApiKeyStatus =
  | { state: 'missing' } // nothing saved
  | { state: 'configured'; lastFour: string }
  | { state: 'unreadable' } // saved but cannot be decrypted, so it must be entered again
  | { state: 'unavailable' } // the OS offers no encryption, so nothing can be saved
