// Injected only into the packaged test build. The provider never reads a key.
import './network-guard.ts'
import type { HostSessionOptions } from '../../src/core/agent/host-session.ts'
import { createMockProvider } from '../../src/core/llm/mock-provider.ts'
import { packagedScripts } from './packaged-scenarios.ts'

export const __JARVIS_TEST_PROVIDER__: HostSessionOptions['provider'] = (_apiKey, template) =>
  createMockProvider(packagedScripts[template])
