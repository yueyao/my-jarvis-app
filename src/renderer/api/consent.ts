import type { GrantConsentRequest } from '../../shared/consent'

export const getConsentStatus = (workspaceId: string) =>
  window.jarvisApi.getConsentStatus(workspaceId)
export const grantConsent = (request: GrantConsentRequest) => window.jarvisApi.grantConsent(request)
export const revokeConsent = (workspaceId: string) => window.jarvisApi.revokeConsent(workspaceId)
