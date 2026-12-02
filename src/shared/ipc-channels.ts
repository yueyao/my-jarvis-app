export const workspaceChannels = {
  list: 'workspace:list',
  select: 'workspace:select'
} as const

export const settingsChannels = {
  apiKeyStatus: 'settings:api-key-status',
  saveApiKey: 'settings:save-api-key',
  clearApiKey: 'settings:clear-api-key'
} as const
