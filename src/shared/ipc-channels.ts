export const workspaceChannels = {
  list: 'workspace:list',
  select: 'workspace:select'
} as const

export const settingsChannels = {
  apiKeyStatus: 'settings:api-key-status',
  saveApiKey: 'settings:save-api-key',
  clearApiKey: 'settings:clear-api-key'
} as const

export const consentChannels = {
  status: 'consent:status',
  grant: 'consent:grant',
  revoke: 'consent:revoke'
} as const

export const taskChannels = {
  list: 'task:list',
  create: 'task:create',
  events: 'task:events',
  start: 'task:start',
  /** Main → renderer: a task's event stream changed. */
  changed: 'task:changed'
} as const

export const sourceChannels = { locate: 'source:locate' } as const

export const approvalChannels = { decide: 'approval:decide' } as const
