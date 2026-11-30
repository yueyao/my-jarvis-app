import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import ts from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'
import { existsSync, readFileSync } from 'node:fs'
import { stableListKey } from './scripts/ci/stable-list-key.mjs'
import { layerImports } from './scripts/ci/layer-imports.mjs'

const typed = ['**/*.ts', '**/*.vue']
const parserOptions = {
  projectService: true,
  extraFileExtensions: ['.vue'],
  tsconfigRootDir: import.meta.dirname
}
const exceptions = JSON.parse(
  readFileSync(new URL('./scripts/ci/lint-exceptions.json', import.meta.url), 'utf8')
)
const today = new Date().toISOString().slice(0, 10)
const overrides = exceptions.map(({ file, rule, owner, reason, expires }) => {
  if (
    !owner?.trim() ||
    !reason?.trim() ||
    !rule ||
    !/^\d{4}-\d\d-\d\d$/.test(expires) ||
    new Date(expires).toISOString().slice(0, 10) !== expires ||
    expires <= today ||
    !/^(?:src|scripts|eval)\/[\w./-]+\.(?:vue|ts|mjs)$/.test(file) ||
    file.split('/').includes('..') ||
    !existsSync(file)
  ) {
    throw new Error(
      'Invalid or expired lint exception: ' + JSON.stringify({ file, rule, owner, expires })
    )
  }
  return { files: [file], rules: { [rule]: 'off' } }
})

export default defineConfig(
  globalIgnores(['dist/**', 'out/**', 'coverage/**', 'eval/fixtures/**', '.pa/**']),
  {
    files: ['**/*.{ts,mjs,vue,js,cjs}'],
    extends: [js.configs.recommended],
    rules: {
      'no-warning-comments': [
        'error',
        {
          terms: ['istanbul ignore', 'v8 ignore', 'c8 ignore', 'node:coverage', 'gitleaks:allow'],
          location: 'anywhere'
        }
      ]
    },
    linterOptions: { noInlineConfig: true }
  },
  { files: ['**/*.{mjs,cjs,js}'], languageOptions: { globals: globals.node } },
  {
    files: ['scripts/ci/verify-packaged.mjs'],
    languageOptions: { globals: { window: 'readonly' } }
  },
  {
    files: typed,
    extends: [ts.configs.recommendedTypeChecked],
    languageOptions: { parserOptions },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/only-throw-error': [
        'error',
        { allowThrowingAny: false, allowThrowingUnknown: false }
      ],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': true }
      ]
    }
  },
  {
    files: ['**/*.vue'],
    plugins: { lists: { rules: { 'stable-key': stableListKey } } },
    extends: [vue.configs['flat/recommended']],
    languageOptions: { parser: vueParser, parserOptions: { ...parserOptions, parser: ts.parser } },
    rules: {
      'lists/stable-key': 'error',
      'vue/no-v-html': 'error',
      'vue/require-v-for-key': 'error',
      'vue/valid-v-for': 'error',
      'vue/no-restricted-syntax': [
        'error',
        {
          selector:
            "VAttribute[directive=true][key.argument.name='key'] MemberExpression[object.name='Math'][property.name='random'], VAttribute[directive=true][key.argument.name='key'] MemberExpression[object.name='Date'][property.name='now']",
          message: 'Use a stable item identity as the key.'
        }
      ]
    }
  },
  {
    files: ['src/**/*.{ts,vue,js}'],
    ignores: ['**/*.test.ts'],
    plugins: { jarvis: { rules: { 'layer-imports': layerImports } } },
    rules: {
      'jarvis/layer-imports': 'error',
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'no-console': 'error'
    }
  },
  {
    files: ['src/{renderer,shared}/**/*.{ts,vue,js}'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'process',
        'Buffer',
        'global',
        'require',
        'module',
        '__dirname',
        '__filename'
      ]
    }
  },
  {
    files: ['src/preload/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'electron',
              allowImportNames: ['contextBridge', 'ipcRenderer'],
              allowTypeImports: true,
              message: 'Use named bridge APIs in preload.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/main/security/log-sanitizer.ts'],
    rules: { 'no-console': ['error', { allow: ['error'] }] }
  },
  {
    files: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          ignoreVoid: false,
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['test', 'it', 'describe'] }
          ]
        }
      ],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-expect-error': 'allow-with-description',
          minimumDescriptionLength: 8
        }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[property.name='only'], MemberExpression[property.value='only'], Property[key.name='only'][value.value=true], Property[key.value='only'][value.value=true]",
          message: 'Focused tests must not be committed.'
        }
      ]
    }
  },
  prettier,
  ...overrides
)
