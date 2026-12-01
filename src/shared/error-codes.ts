// Model provider failures shown to the user and recorded in task events. Codes never carry
// server-provided text, so they are safe to log and to send to the renderer.
export const providerErrorCodes = [
  'unauthorized', // 401, 403: wrong or revoked API key
  'insufficient_balance', // 402
  'rate_limited', // 429
  'invalid_request', // 400, 413, 422 and other 4xx
  'server_error', // 5xx, or the server stopped generation for lack of resources
  'network', // connection failed or closed before the stream finished
  'timeout', // no bytes within the idle timeout, or 408
  'cancelled', // the caller aborted the request
  'bad_response' // the stream could not be parsed as DeepSeek chunks
] as const

export type ProviderErrorCode = (typeof providerErrorCodes)[number]
