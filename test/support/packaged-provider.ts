// Injected only into the packaged test build. The provider never reads a key.
import './network-guard.ts'
import type { HostSessionOptions } from '../../src/core/agent/host-session.ts'
import { createMockProvider } from '../../src/core/llm/mock-provider.ts'
import { pdfScript } from './pdf-scenario.ts'
import { packagedScripts } from './packaged-scenarios.ts'

export const __JARVIS_TEST_PROVIDER__: HostSessionOptions['provider'] = (
  _apiKey,
  template,
  request
) => createMockProvider(request === '整理 Fen 周报' ? pdfScript : packagedScripts[template])
