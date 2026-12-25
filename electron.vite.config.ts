import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

// Both processes get T1. Only the utilityProcess needs the scripted provider.
const testImports: Plugin = {
  name: 'jarvis-packaged-tests',
  transform(code, id) {
    if (id === resolve('src/main/index.ts')) {
      return `import '../../test/support/network-guard.ts'\n${code}`
    }
    if (id === resolve('src/main/agent-host/entry.ts')) {
      return `import { __JARVIS_TEST_PROVIDER__ } from '../../../test/support/packaged-provider.ts'\n${code}`
    }
    return null
  }
}

export default defineConfig(({ mode, command }) => {
  const testBuild = command === 'build' && mode === 'jarvis-test'
  return {
    main: {
      define: { __JARVIS_TEST_BUILD__: JSON.stringify(testBuild) },
      // No test module is resolved by the release build, even for the forked entry.
      plugins: testBuild ? [testImports] : []
    },
    preload: {
      build: {
        rollupOptions: {
          output: {
            format: 'cjs',
            entryFileNames: '[name].cjs',
            inlineDynamicImports: true
          }
        }
      }
    },
    renderer: { plugins: [vue()] }
  }
})
