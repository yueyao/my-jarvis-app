import { readFileSync } from 'node:fs'

const { build } = JSON.parse(readFileSync('package.json', 'utf8'))

export default {
  ...build,
  appId: 'com.yueyao.my-jarvis-app.test',
  productName: 'My Jarvis Test',
  directories: { output: 'dist/test' },
  files: ['package.json', { from: 'dist/test-out', to: 'out', filter: ['**/*', '!**/*.map'] }]
}
